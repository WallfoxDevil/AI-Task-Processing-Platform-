"""
AI Task Processing Platform - Python background worker.

Workflow:
  1. BRPOP a task id from the Redis queue (blocking pop, list acts as FIFO).
  2. Load the task document from MongoDB.
  3. Mark status RUNNING, append a log entry.
  4. Execute the requested operation.
  5. Save result + logs, mark status SUCCESS or FAILED.

Designed to run as multiple replicas (Kubernetes Deployment) since each
worker independently BRPOPs from the same queue -> horizontal scaling is safe.
"""

import logging
import os
import signal
import sys
import time
from datetime import datetime, timezone

import redis
from bson.objectid import ObjectId
from pymongo import MongoClient
from pymongo.errors import PyMongoError

from operations import UnsupportedOperationError, run_operation

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO"),
    format="%(asctime)s [worker] %(levelname)s %(message)s",
)
log = logging.getLogger("worker")

MONGO_URI = os.environ.get("MONGO_URI", "mongodb://localhost:27017/ai_task_platform")
REDIS_URL = os.environ.get("REDIS_URL", "redis://localhost:6379")
QUEUE_NAME = os.environ.get("TASK_QUEUE_NAME", "ai_task_queue")
BRPOP_TIMEOUT_SECONDS = int(os.environ.get("BRPOP_TIMEOUT_SECONDS", "5"))
MAX_RETRIES = int(os.environ.get("TASK_MAX_RETRIES", "2"))

_shutdown = False


def _handle_signal(signum, frame):
    global _shutdown
    log.info("received signal %s, finishing current task then exiting...", signum)
    _shutdown = True


signal.signal(signal.SIGTERM, _handle_signal)
signal.signal(signal.SIGINT, _handle_signal)


def connect_mongo():
    for attempt in range(1, 11):
        try:
            client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=5000)
            client.admin.command("ping")
            log.info("connected to MongoDB")
            return client
        except PyMongoError as exc:
            log.warning("mongo connection attempt %s failed: %s", attempt, exc)
            time.sleep(3)
    log.error("could not connect to MongoDB, exiting")
    sys.exit(1)


def connect_redis():
    for attempt in range(1, 11):
        try:
            client = redis.Redis.from_url(REDIS_URL, decode_responses=True)
            client.ping()
            log.info("connected to Redis")
            return client
        except redis.RedisError as exc:
            log.warning("redis connection attempt %s failed: %s", attempt, exc)
            time.sleep(3)
    log.error("could not connect to Redis, exiting")
    sys.exit(1)


def now():
    return datetime.now(timezone.utc)


def process_task(tasks_collection, task_id: str):
    try:
        oid = ObjectId(task_id)
    except Exception:
        log.error("invalid task id received from queue: %s", task_id)
        return

    task = tasks_collection.find_one({"_id": oid})
    if not task:
        log.warning("task %s not found in DB (may have been deleted)", task_id)
        return

    log.info("picked up task %s (operation=%s)", task_id, task.get("operation"))

    tasks_collection.update_one(
        {"_id": oid},
        {
            "$set": {"status": "RUNNING", "startedAt": now(), "updatedAt": now()},
            "$push": {"logs": {"timestamp": now(), "message": "Worker picked up task, status=RUNNING"}},
        },
    )

    try:
        result = run_operation(task["operation"], task.get("inputText", ""))
        tasks_collection.update_one(
            {"_id": oid},
            {
                "$set": {
                    "status": "SUCCESS",
                    "result": result,
                    "finishedAt": now(),
                    "updatedAt": now(),
                },
                "$push": {"logs": {"timestamp": now(), "message": "Task completed successfully"}},
            },
        )
        log.info("task %s completed successfully", task_id)
    except UnsupportedOperationError as exc:
        tasks_collection.update_one(
            {"_id": oid},
            {
                "$set": {
                    "status": "FAILED",
                    "error": str(exc),
                    "finishedAt": now(),
                    "updatedAt": now(),
                },
                "$push": {"logs": {"timestamp": now(), "message": f"Task failed: {exc}"}},
            },
        )
        log.error("task %s failed: %s", task_id, exc)
    except Exception as exc:  # noqa: BLE001 - top level worker safety net
        tasks_collection.update_one(
            {"_id": oid},
            {
                "$set": {
                    "status": "FAILED",
                    "error": f"Unexpected error: {exc}",
                    "finishedAt": now(),
                    "updatedAt": now(),
                },
                "$push": {"logs": {"timestamp": now(), "message": f"Unexpected error: {exc}"}},
            },
        )
        log.exception("unexpected error processing task %s", task_id)


def main():
    mongo_client = connect_mongo()
    db_name = MONGO_URI.rsplit("/", 1)[-1].split("?")[0] or "ai_task_platform"
    db = mongo_client[db_name]
    tasks_collection = db["tasks"]

    redis_client = connect_redis()

    log.info("worker started, listening on queue '%s'", QUEUE_NAME)

    while not _shutdown:
        try:
            item = redis_client.brpop(QUEUE_NAME, timeout=BRPOP_TIMEOUT_SECONDS)
        except redis.RedisError as exc:
            log.error("redis error while polling queue: %s, retrying in 3s", exc)
            time.sleep(3)
            continue

        if item is None:
            continue  # timeout elapsed, loop again (lets us check _shutdown)

        _, task_id = item
        process_task(tasks_collection, task_id)

    log.info("worker shutting down cleanly")


if __name__ == "__main__":
    main()
