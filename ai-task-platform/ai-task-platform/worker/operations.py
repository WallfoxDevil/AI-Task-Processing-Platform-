"""
AI task operations supported by the worker.

Each operation is a pure function: (input_text: str) -> str
This keeps the processing logic easy to unit-test and easy to extend
(e.g. swapping in real ML/AI calls later) without touching queue/DB code.
"""


class UnsupportedOperationError(Exception):
    pass


def op_uppercase(text: str) -> str:
    return text.upper()


def op_lowercase(text: str) -> str:
    return text.lower()


def op_reverse_string(text: str) -> str:
    return text[::-1]


def op_word_count(text: str) -> str:
    words = [w for w in text.strip().split() if w]
    return str(len(words))


OPERATIONS = {
    "UPPERCASE": op_uppercase,
    "LOWERCASE": op_lowercase,
    "REVERSE_STRING": op_reverse_string,
    "WORD_COUNT": op_word_count,
}


def run_operation(operation: str, text: str) -> str:
    fn = OPERATIONS.get(operation)
    if fn is None:
        raise UnsupportedOperationError(f"Unsupported operation: {operation}")
    return fn(text)
