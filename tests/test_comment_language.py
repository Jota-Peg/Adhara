import io
import re
import tokenize
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PATTERNS = ('src/**/*.ts', 'src/**/*.tsx', 'src/**/*.css', 'server/*.py', 'scripts/*.py', 'scripts/*.mjs', 'scripts/*.sh',
            'playwright.config.ts')
SKIPPED = {'src/i18n/pt-BR.ts', 'server/creation_texts.py'}
PORTUGUESE = re.compile('[ãõçáéíóúâêôàÃÕÇÁÉÍÓÚÂÊÔÀ]')
EXCEPTIONS = {}


def python_comments(text):
    import ast
    found = []
    for token in tokenize.generate_tokens(io.StringIO(text).readline):
        if token.type == tokenize.COMMENT:
            found.append((token.start[0], token.string))
    for node in ast.walk(ast.parse(text)):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            first = node.body[0] if node.body else None
            if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str):
                found.append((first.lineno, first.value.value))
    return found


def c_like_comments(text, css=False, hash_comments=False):
    found = []
    i, n, line = 0, len(text), 1
    template_depth = []
    braces = 0
    while i < n:
        ch = text[i]
        nxt = text[i + 1] if i + 1 < n else ''
        if ch == '\n':
            line += 1
            i += 1
        elif ch == '/' and nxt == '*':
            end = text.find('*/', i + 2)
            end = n if end < 0 else end + 2
            found.append((line, text[i:end]))
            line += text.count('\n', i, end)
            i = end
        elif ch == '/' and nxt == '/' and not css:
            end = text.find('\n', i)
            end = n if end < 0 else end
            found.append((line, text[i:end]))
            i = end
        elif ch == '#' and hash_comments and (i == 0 or text[i - 1] in ' \t\n'):
            end = text.find('\n', i)
            end = n if end < 0 else end
            found.append((line, text[i:end]))
            i = end
        elif ch in '"\'':
            j = i + 1
            while j < n and text[j] != ch and text[j] != '\n':
                j += 2 if text[j] == '\\' else 1
            i = j + 1
        elif ch == '`' and not css:
            i = skip_template(text, i, found, line)
            line = text.count('\n', 0, i) + 1
        elif ch == '/' and not css and regex_may_start(text, i):
            j = i + 1
            in_class = False
            while j < n and text[j] != '\n' and (text[j] != '/' or in_class):
                if text[j] == '\\':
                    j += 1
                elif text[j] == '[':
                    in_class = True
                elif text[j] == ']':
                    in_class = False
                j += 1
            i = j + 1
        else:
            i += 1
    return found


def regex_may_start(text, i):
    before = text[:i].rstrip()
    return not before or before[-1] in '(,=:[!&|?{};+-*%<>~^' or before.endswith(('return', 'typeof'))


def skip_template(text, i, found, line):
    n = len(text)
    j = i + 1
    while j < n:
        if text[j] == '\\':
            j += 2
        elif text[j] == '`':
            return j + 1
        elif text[j] == '$' and text[j + 1:j + 2] == '{':
            depth, k = 1, j + 2
            while k < n and depth:
                if text[k] == '{':
                    depth += 1
                elif text[k] == '}':
                    depth -= 1
                elif text[k] == '`':
                    k = skip_template(text, k, found, 0) - 1
                elif text[k] in '"\'':
                    quote = text[k]
                    k += 1
                    while k < n and text[k] != quote and text[k] != '\n':
                        k += 2 if text[k] == '\\' else 1
                k += 1
            j = k
        else:
            j += 1
    return n


def comments_of(path):
    text = path.read_text(encoding='utf-8')
    if path.suffix == '.py':
        return python_comments(text)
    return c_like_comments(text, css=path.suffix == '.css', hash_comments=path.suffix == '.sh')


class CommentLanguageTests(unittest.TestCase):
    def test_comments_have_no_portuguese_letters(self):
        files = sorted({p for pattern in PATTERNS for p in ROOT.glob(pattern)})
        self.assertGreater(len(files), 50)
        problems = []
        for path in files:
            rel = str(path.relative_to(ROOT))
            if rel in SKIPPED or 'node_modules' in path.parts:
                continue
            for line, comment in comments_of(path):
                if (rel, comment.strip()) in EXCEPTIONS:
                    continue
                offset = next((k for k, row in enumerate(comment.split('\n')) if PORTUGUESE.search(row)), None)
                if offset is not None:
                    problems.append(f'{rel}:{line + offset}')
        self.assertEqual(problems, [], 'comments in Portuguese (the comment rule in CONTRIBUTING.md › Propose a change)')

    def test_a_string_is_not_a_comment(self):
        self.assertEqual(python_comments("x = '# ação'\n"), [])
        self.assertEqual(c_like_comments("const a = '// ação'; const b = `/* ação ${1} */`; // ok\n"), [(1, '// ok')])
        self.assertEqual(python_comments('def f():\n    """ação"""\n'), [(2, 'ação')])


if __name__ == '__main__':
    unittest.main()
