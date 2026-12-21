from .price import calculate as total


def receipt(items: int) -> int:
    return total(items)
