import pytest
from operations import run_operation, UnsupportedOperationError


def test_uppercase():
    assert run_operation("UPPERCASE", "hello") == "HELLO"


def test_lowercase():
    assert run_operation("LOWERCASE", "HELLO") == "hello"


def test_reverse_string():
    assert run_operation("REVERSE_STRING", "abc") == "cba"


def test_word_count():
    assert run_operation("WORD_COUNT", "the quick brown fox") == "4"


def test_unsupported_operation():
    with pytest.raises(UnsupportedOperationError):
        run_operation("DOES_NOT_EXIST", "text")
