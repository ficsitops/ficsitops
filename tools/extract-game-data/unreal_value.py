import re


class UnrealValueError(ValueError):
    pass


TOKEN = re.compile(r"""(?P<punct>[(),=])|(?P<scalar>(?:"(?:\\.|[^"\\])*"|'[^']*'|[^(),="'\s])+)""", re.DOTALL)
QUOTED = re.compile(r'"((?:\\.|[^"\\])*)"', re.DOTALL)
WRAPPED_PATH = re.compile(r"""[\w/.]+'"?(/[^'"]+)"?'""")
PLAIN_PATH = re.compile(r"""/[^'"]+""")


def _tokenize(text):
    tokens = []
    position = 0
    while position < len(text):
        match = TOKEN.match(text, position)
        if not match:
            raise UnrealValueError(f"Unexpected character at offset {position}")
        tokens.append((match.lastgroup, match[0], position))
        position = match.end()
    return tokens


def _scalar(text):
    quoted = QUOTED.fullmatch(text)
    return re.sub(r"\\(.)", r"\1", quoted[1], flags=re.DOTALL) if quoted else text


def parse(text):
    tokens = _tokenize(text)
    index = 0

    def peek(symbol):
        return index < len(tokens) and tokens[index][:2] == ("punct", symbol)

    def take(symbol):
        nonlocal index
        if not peek(symbol):
            where = tokens[index][2] if index < len(tokens) else len(text)
            raise UnrealValueError(f"Expected {symbol!r} at offset {where}")
        index += 1

    def scalar():
        nonlocal index
        if index >= len(tokens) or tokens[index][0] != "scalar":
            where = tokens[index][2] if index < len(tokens) else len(text)
            raise UnrealValueError(f"Expected a value at offset {where}")
        index += 1
        return _scalar(tokens[index - 1][1])

    def value():
        nonlocal index
        if not peek("("):
            return scalar()
        take("(")
        if peek(")"):
            take(")")
            return []
        is_struct = index + 1 < len(tokens) and tokens[index + 1][:2] == ("punct", "=")
        result = {} if is_struct else []
        while True:
            if is_struct:
                key = scalar()
                if key in result:
                    raise UnrealValueError(f"Duplicate key {key!r}")
                take("=")
                result[key] = value()
            else:
                result.append(value())
            if peek(")"):
                take(")")
                return result
            take(",")

    result = value()
    if index != len(tokens):
        raise UnrealValueError(f"Trailing data at offset {tokens[index][2]}")
    return result


def object_path(reference):
    match = WRAPPED_PATH.fullmatch(reference)
    path = match[1] if match else reference
    if not PLAIN_PATH.fullmatch(path) or "." not in path.rsplit("/", 1)[-1]:
        raise UnrealValueError("Expected an object path")
    return path


def class_id(reference):
    return object_path(reference).rsplit(".", 1)[-1]
