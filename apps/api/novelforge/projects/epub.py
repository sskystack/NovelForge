"""Read local EPUB text in package reading order."""

import posixpath
from html.parser import HTMLParser
from io import BytesIO
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree
from zipfile import ZipFile

MAX_UPLOAD = 32 * 1024 * 1024
MAX_DOCUMENT = 8 * 1024 * 1024
MAX_EXPANDED = 64 * 1024 * 1024
MAX_TEXT = 2_000_000


def member_path(path, base=""):
    parts = urlsplit(path)
    name = posixpath.normpath(posixpath.join(base, unquote(parts.path)))
    if parts.scheme or parts.netloc or name.startswith(("/", "../")) or "\\" in name:
        raise ValueError("external or unsafe path")
    return name


def xml(data):
    if b"\0" in data or b"<!DOCTYPE" in data.upper() or b"<!ENTITY" in data.upper():
        raise ValueError("unexpected XML declaration")
    return ElementTree.fromstring(data)


class ChapterText(HTMLParser):
    _ignore = {"script", "style", "head", "svg", "nav", "noscript", "iframe", "template"}
    _blocks = {"article", "section", "div", "p", "br", "li", "td", "blockquote", "hr"}
    _headings = {"h1", "h2", "h3", "h4", "h5", "h6"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.heading = []
        self.title = ""
        self.hidden = []
        self.in_heading = False

    def handle_starttag(self, tag, attrs):
        if tag in self._ignore:
            self.hidden.append(tag)
        if self.hidden:
            return
        if tag in self._headings:
            self.in_heading = True
            self.heading = []
        if tag in self._blocks or tag in self._headings:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if self.hidden:
            if self.hidden[-1] == tag:
                self.hidden.pop()
            return
        if tag in self._headings:
            self.in_heading = False
            if not self.title:
                self.title = " ".join("".join(self.heading).split())[:200]
        if tag in self._blocks or tag in self._headings:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(" ".join(data.splitlines()))
            if self.in_heading:
                self.heading.append(data)


def unpack_epub(payload):
    with ZipFile(BytesIO(payload)) as archive:
        members = archive.infolist()
        if len(members) > 5000 or sum(member.file_size for member in members) > MAX_EXPANDED:
            raise ValueError("archive is too large")
        expanded = 0

        def read(path):
            nonlocal expanded
            member = archive.getinfo(path)
            expanded += member.file_size
            if member.file_size > MAX_DOCUMENT or expanded > MAX_EXPANDED:
                raise ValueError("document is too large")
            return archive.read(member)

        container = xml(read("META-INF/container.xml"))
        package_path = member_path(container.find(".//{*}rootfile").attrib["full-path"])
        package = xml(read(package_path))
        title = (package.findtext(".//{*}metadata/{*}title") or "").strip()[:200]
        manifest = {
            item.attrib["id"]: item.attrib["href"]
            for item in package.findall(".//{*}manifest/{*}item")
            if item.attrib.get("media-type") in {"application/xhtml+xml", "text/html"}
            and "nav" not in item.attrib.get("properties", "").split()
        }
        text, boundaries, size = [], [], 0
        for item in package.findall(".//{*}spine/{*}itemref"):
            if item.attrib.get("linear") == "no" or item.attrib.get("idref") not in manifest:
                continue
            path = member_path(manifest[item.attrib["idref"]], posixpath.dirname(package_path))
            document = ChapterText()
            document.feed(read(path).decode("utf-8-sig"))
            document.close()
            lines = [line.strip() for line in "".join(document.parts).splitlines() if line.strip()]
            if not lines:
                continue
            chapter = "\n\n".join(lines) + "\n\n"
            boundaries.append({"offset": size, "title": document.title or f"第 {len(text) + 1} 章"})
            text.append(chapter)
            size += len(chapter)
            if size > MAX_TEXT:
                raise ValueError("text is too large")
        if not text:
            raise ValueError("no readable spine document")
        return {"title": title, "text": "".join(text), "boundaries": boundaries}
