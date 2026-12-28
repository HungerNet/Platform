"""Turns a README, or a description from Modrinth or PyPI, into the Markdown project pages show.

The sites' renderer (``packages/ui/src/Markdown.tsx``) shows HTML as text and knows one way to
write each thing, on purpose. READMEs use more: HTML for centred logos, reference links, badges,
and addresses relative to the repository. This rewrites those. It isn't what keeps pages safe:
the renderer is, for text from here like for text people type.

Every pattern has a bounded length, so a README made to be slow isn't.
"""

from __future__ import annotations

import html
import re
from urllib.parse import urljoin

# What a project's page may hold (``ProjectWriteRequest.body``).
MAX_BODY = 50_000
# Longer READMEs are cut before they are read: far beyond what fits, and quick to go through.
MAX_SOURCE = 200_000

_FENCE = re.compile(r"^(\s*)(`{3,}|~{3,})(.*)$")
_CODE = re.compile(r"(?<!`)(`{1,3})(?!`)([^`\n]{1,2000})\1(?!`)")
_KEPT = re.compile("\x00(\\d+)\x00")
_HEADING = re.compile(r"<h([1-6])(?:\s[^<>]{0,500})?>(.{0,2000}?)</h\1\s*>", re.I | re.S)
_SUMMARY = re.compile(r"<summary(?:\s[^<>]{0,500})?>(.{0,1000}?)</summary\s*>", re.I | re.S)
_AUTOLINK = re.compile(r"<(https?://[^\s<>]{1,2000})>", re.I)
_TAG = re.compile(r"<(/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s[^<>]{0,3000}|/)?)>")
_ATTRIBUTE = re.compile(r"""([\w:-]{1,40})\s{0,5}=\s{0,5}(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))""")
_DEFINITION = re.compile(
    r"^ {0,3}\[([^\]\n^][^\]\n]{0,200})\]:[ \t]{0,20}<?([^\s<>]{1,2000})>?"
    r"(?:[ \t]{1,20}(?:\"[^\"\n]{0,500}\"|'[^'\n]{0,500}'|\([^)\n]{0,500}\)))?[ \t]{0,20}$",
    re.M,
)
_TARGET = (
    r"(?:\(\s{0,5}(<[^<>\n]{0,2000}>|[^\s()<>]{0,2000}(?:\([^\s()]{0,500}\)[^\s()<>]{0,500}){0,5})"
    r"(?:\s{1,5}(?:\"[^\"\n]{0,500}\"|'[^'\n]{0,500}'))?\s{0,5}\)|\[([^\[\]\n]{0,200})\])?"
)
_IMAGE = re.compile(r"!\[([^\[\]]{0,500})\]" + _TARGET)
_LINK = re.compile(r"(?<!!)\[([^\[\]]{1,1000})\]" + _TARGET)
_SCHEME = re.compile(r"[a-z][a-z0-9+.-]*:", re.I)
_ALERT = re.compile(r"^(\s*>\s*)\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$", re.M)
_ITEM = re.compile(r"\s*(?:[-*+]|\d+[.)])\s+\S")

_MARKS = {
    "b": "**",
    "strong": "**",
    "i": "*",
    "em": "*",
    "code": "`",
    "kbd": "`",
    "samp": "`",
    "tt": "`",
}
_BLOCKS = frozenset(
    "p div center table thead tbody tr ul ol dl dt dd details blockquote section article header "
    "footer figure figcaption pre".split()
)
_DROPPED = frozenset(
    "span sub sup small u s del ins strike font picture source video abbr dfn mark q var".split()
)


def _attributes(text: str) -> dict[str, str]:
    return {
        name.lower(): html.unescape(double or single or bare)
        for name, double, single, bare in _ATTRIBUTE.findall(text)
    }


def _one_line(text: str) -> str:
    return " ".join(text.split())


class _Reader:
    """One README: where it is, and the pieces nothing may change any more."""

    def __init__(self, page: str, path: str | None) -> None:
        self.page = page
        self.root = page.removesuffix(path) if path else None
        self.kept: list[str] = []
        self.definitions: dict[str, str] = {}

    def keep(self, text: str) -> str:
        self.kept.append(text)
        return f"\x00{len(self.kept) - 1}\x00"

    def restore(self, text: str) -> str:
        # A link can hold an image, and its description code.
        for _ in range(4):
            if "\x00" not in text:
                break
            text = _KEPT.sub(lambda match: self.kept[int(match.group(1))], text)
        return text

    def address(self, target: str, *, image: bool) -> str | None:
        target = target.strip().removeprefix("<").removesuffix(">").strip()
        if not target or "\x00" in target:
            return None
        if target.startswith("#"):
            url = self.page + target
        elif target.startswith("//"):
            url = f"https:{target}"
        elif _SCHEME.match(target):
            if not target.lower().startswith(("https://", "http://", "mailto:")):
                return None
            url = target
        elif self.root is None:
            # Relative to files that aren't on this site.
            return None
        else:
            try:
                url = (
                    self.root + target.lstrip("/")
                    if target.startswith("/")
                    else urljoin(self.page, target)
                )
            except ValueError:
                return None
        if image and url.startswith("https://github.com/"):
            # The page about a file, not the file.
            url = re.sub(r"^(https://github\.com/[^/]+/[^/]+)/blob/", r"\1/raw/", url)
        return re.sub(r"\s", "%20", url).replace("(", "%28").replace(")", "%29")

    def link(self, match: re.Match[str], *, image: bool) -> str:
        label, inline, reference = match.groups()
        target = inline
        if target is None:
            target = self.definitions.get(_one_line(reference or label).lower())
            if target is None:
                return match.group(0)
        url = self.address(target, image=image)
        label = _one_line(label)
        if url is None or not (label or image):
            return label
        return self.keep(f"{'!' if image else ''}[{label}]({url})")


def _set_code_aside(text: str, reader: _Reader) -> str:
    """Without comments, and with code replaced by placeholders."""
    out: list[str] = []
    fence: tuple[str, int, str] | None = None
    code: list[str] = []
    comment = False

    def close() -> None:
        assert fence is not None
        longest = max((len(run) for run in re.findall(r"`{3,}", "\n".join(code))), default=2)
        marks = "`" * max(3, longest + 1)
        out.append(reader.keep("\n".join([f"{marks}{fence[2]}", *code, marks])))
        code.clear()

    for line in text.split("\n"):
        if fence is not None:
            end = line.strip()
            if end.startswith(fence[0]) and not end.strip(fence[0][0]):
                close()
                fence = None
            else:
                indent = len(line) - len(line.lstrip())
                code.append(line[min(indent, fence[1]) :])
            continue
        if not comment and (opened := _FENCE.match(line)):
            if opened.group(2)[0] == "~" or "`" not in opened.group(3):
                fence = (opened.group(2), len(opened.group(1)), opened.group(3).strip())
                continue
        kept, position = "", 0
        while position <= len(line):
            if comment:
                end_at = line.find("-->", position)
                if end_at < 0:
                    break
                comment, position = False, end_at + 3
            start = line.find("<!--", position)
            if start < 0:
                kept += line[position:]
                break
            if line.count("`", 0, start) % 2:  # someone writing about comments
                kept += line[position : start + 4]
                position = start + 4
                continue
            kept += line[position:start]
            comment, position = True, start + 4
        out.append(kept)
    if fence is not None:
        close()
    return _CODE.sub(lambda match: reader.keep(f"`{match.group(2).strip()}`"), "\n".join(out))


def _without_html(text: str) -> str:
    def heading(match: re.Match[str]) -> str:
        return f"\n\n{'#' * min(int(match.group(1)), 4)} {_one_line(match.group(2))}\n\n"

    def summary(match: re.Match[str]) -> str:
        words = re.sub(
            r"</?(?:b|strong|h[1-6])(?:\s[^<>]{0,500})?>", "", match.group(1), flags=re.I
        )
        # A heading was already made of what's in one.
        return f"\n\n**{_one_line(words).lstrip('# ')}**\n\n" if words.strip() else ""

    targets: list[str | None] = []

    def tag(match: re.Match[str]) -> str:
        closing, name, rest = bool(match.group(1)), match.group(2).lower(), match.group(3)
        if name == "img":
            values = _attributes(rest)
            alt = re.sub(r"[\[\]]", "", values.get("alt", ""))
            return f"![{_one_line(alt)}](<{values['src'].strip()}>)" if values.get("src") else ""
        if name == "iframe":
            source = re.sub(r"[<>\s]", "", _attributes(rest).get("src", ""))
            return f"\n\n[Watch the video](<{source}>)\n\n" if source and not closing else ""
        if name == "a":
            if closing:
                target = targets.pop() if targets else None
                return f"](<{target}>)" if target else ""
            targets.append(re.sub(r"[<>\s]", "", _attributes(rest).get("href", "")) or None)
            return "[" if targets[-1] else ""
        if name in _MARKS:
            return _MARKS[name]
        if name == "br":
            return " "
        if name == "hr":
            return "\n\n---\n\n"
        if name == "li":
            return "\n" if closing else "\n- "
        if name in ("td", "th"):
            return " "
        if name in _BLOCKS:
            return "\n\n"
        # Anything else is more likely a placeholder, such as <version>.
        return "" if name in _DROPPED else match.group(0)

    text = _SUMMARY.sub(summary, _HEADING.sub(heading, text))
    return html.unescape(_TAG.sub(tag, text)).replace("\xa0", " ")


def _tidy(text: str) -> str:
    """Headings, notes and list items the way the renderer reads them."""
    text = _ALERT.sub(lambda m: f"{m.group(1)}**{m.group(2).capitalize()}:**", text)
    out: list[str] = []
    in_item = False
    for raw in text.split("\n"):
        line = raw.rstrip()
        words = line.strip()
        if re.fullmatch(r"#{5,6}\s.*", words):
            line = f"#### {words.lstrip('#').strip()}"
        elif re.fullmatch(r"#{1,4}\s.*", words):
            line = re.sub(r"\s+#+$", "", line)
        elif re.fullmatch(r"=+|-{2,}", words) and out and re.match(r"[^\s#>|*+-]", out[-1]):
            # Underlined text is a heading.
            title = [out.pop().strip()]
            while out and re.match(r"[^\s#>|*+-]", out[-1]):
                title.insert(0, out.pop().strip())
            out.append(f"{'#' if words[0] == '=' else '##'} {' '.join(title)}")
            in_item = False
            continue
        elif re.fullmatch(r"(?:[-*_]\s*){3,}", words):
            line = "---"
        if _ITEM.match(line):
            in_item = True
        elif in_item and words and line[0].isspace() and not re.match(r"[>|]|#{1,4}\s", words):
            # A list item that goes on in the next line.
            out[-1] = f"{out[-1]} {words}"
            continue
        else:
            in_item = False
        out.append(line)
    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip()


def _shorten(text: str, page: str, site: str) -> str:
    if len(text) <= MAX_BODY:
        return text
    more = f"\n\n[Read the rest on {site}]({page})"
    room = MAX_BODY - len(more) - 60
    cut = text[:room]
    cut = cut[: cut.rfind("\n")] if "\n" in cut else cut
    fence: str | None = None
    for line in cut.split("\n"):
        marks = re.match(r"`{3,}", line)
        if marks and fence is None:
            fence = marks.group(0)
        elif fence is not None and line == fence:
            fence = None
    if fence is not None:
        # End the code block, or leave it out when its fence is absurdly long.
        cut = f"{cut}\n{fence}" if len(fence) <= 50 else cut[: cut.rfind(f"\n{fence}")]
    return cut.rstrip() + more


def to_page(text: str, *, page: str, path: str | None = None, site: str = "GitHub") -> str:
    """``text`` as a project page's Markdown.

    ``page`` is the text's address on ``site``. For a README on GitHub
    (``…/blob/main/docs/README.md``), ``path`` is where it is in the repository
    (``docs/README.md``); elsewhere there are no files, and links to them are left out.
    """
    text = text[:MAX_SOURCE].replace("\x00", "").removeprefix("\ufeff")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    reader = _Reader(page, path)
    text = _set_code_aside(text, reader)
    text = _AUTOLINK.sub(lambda match: f"[{match.group(1)}](<{match.group(1)}>)", text)
    text = _without_html(text)

    def define(match: re.Match[str]) -> str:
        reader.definitions.setdefault(_one_line(match.group(1)).lower(), match.group(2))
        return ""

    text = _DEFINITION.sub(define, text)
    # Images first: a badge is a link with one in it.
    text = _IMAGE.sub(lambda match: reader.link(match, image=True), text)
    text = _LINK.sub(lambda match: reader.link(match, image=False), text)
    return _shorten(reader.restore(_tidy(text)), page, site)
