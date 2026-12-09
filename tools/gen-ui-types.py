#!/usr/bin/env python3
"""Generate TypeScript interfaces for the engine's view/DTO classes.

The bridge serializes engine objects reflectively with Gson (every non-static, non-transient field, including
inherited ones), so the UI types are derived straight from the Java sources to stay in lockstep with the protocol.

Usage: tools/gen-ui-types.py  (writes ui/src/bridge/generated.ts)
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "ui/src/bridge/generated.ts"
SOURCE_ROOTS = [ROOT / "engine/common/src/main/java", ROOT / "engine/core/src/main/java"]

# Classes the UI receives or sends. Referenced classes are pulled in transitively when they live in these packages.
ENTRY_CLASSES = [
    "mage.view.GameView", "mage.view.GameClientMessage", "mage.view.AbilityPickerView", "mage.view.GameEndView",
    "mage.view.TableClientMessage", "mage.view.DraftClientMessage", "mage.view.ChatMessage",
    "mage.view.UserRequestMessage", "mage.view.TableView", "mage.view.MatchView", "mage.view.RoomUsersView",
    "mage.view.UserView", "mage.view.TournamentView", "mage.view.GameTypeView", "mage.view.TournamentTypeView",
    "mage.view.DraftPickView", "mage.view.DraftView", "mage.view.DeckView", "mage.view.CardsView",
    "mage.view.SimpleCardsView", "mage.view.PermanentView", "mage.view.CommanderView", "mage.view.EmblemView",
    "mage.view.DungeonView", "mage.view.PlaneView", "mage.view.StackAbilityView", "mage.view.AbilityView",
    "mage.cards.decks.DeckCardLists", "mage.game.match.MatchOptions", "mage.game.tournament.TournamentOptions",
    "mage.players.net.UserData", "mage.choices.Choice", "mage.choices.ChoiceImpl",
]
GENERATE_PACKAGES = ("mage.view", "mage.cards.decks", "mage.game.match", "mage.game.tournament", "mage.players.net",
                     "mage.choices", "mage.game.draft", "mage.constants", "mage.util", "mage.game.mulligan",
                     "mage.counters", "mage")
STRING_LIKE = {"String", "UUID", "Character", "char", "Date"}
NUMBER_LIKE = {"int", "long", "double", "float", "short", "byte", "Integer", "Long", "Double", "Float", "Short", "Byte"}
COLLECTIONS = {"List", "ArrayList", "LinkedList", "Set", "HashSet", "LinkedHashSet", "TreeSet", "Collection", "Queue",
               "Deque", "ArrayDeque"}
MAPS = {"Map", "HashMap", "LinkedHashMap", "TreeMap", "ConcurrentHashMap", "EnumMap"}

FIELD_RE = re.compile(
    r"^\s*(?:(?:private|protected|public|final|volatile)\s+)*(?!static\b)(?!transient\b)"
    r"([A-Za-z_][\w.]*(?:<[^;=()]*>)?(?:\[\])*)\s+([a-zA-Z_]\w*)\s*(?:=[^;]*)?;")


def find_source(fqcn: str) -> Path | None:
    rel = fqcn.replace(".", "/") + ".java"
    for root in SOURCE_ROOTS:
        path = root / rel
        if path.exists():
            return path
    return None


def strip_comments(text: str) -> str:
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return re.sub(r"//[^\n]*", "", text)


class JavaClass:
    def __init__(self, fqcn: str, path: Path):
        self.fqcn = fqcn
        self.name = fqcn.rsplit(".", 1)[1]
        self.package = fqcn.rsplit(".", 1)[0]
        text = strip_comments(path.read_text(encoding="utf-8"))
        self.imports = dict(
            (imp.rsplit(".", 1)[1], imp) for imp in re.findall(r"^import\s+([\w.]+);", text, flags=re.M))
        self.wildcards = re.findall(r"^import\s+([\w.]+)\.\*;", text, flags=re.M)
        self.nested_enums = {
            name: [c.strip() for c in re.sub(r"\([^()]*\)", "", body).split(";", 1)[0].split(",")
                   if re.fullmatch(r"[A-Z_][A-Z0-9_]*", c.strip())]
            for name, body in re.findall(r"\benum\s+(\w+)\s*\{([^}]*)\}", text)}
        header = re.search(rf"\b(class|enum|interface)\s+{self.name}\b([^{{]*)\{{", text)
        self.kind = header.group(1) if header else "class"
        head = header.group(2) if header else ""
        ext = re.search(r"extends\s+([\w.]+)(<[^{]*>)?", head)
        self.extends = ext.group(1) if ext and self.kind == "class" else None
        self.extends_generic = ext.group(2) if ext else None
        self.enum_constants: list[str] = []
        self.fields: list[tuple[str, str]] = []
        body = text[header.end():] if header else text
        if self.kind == "enum":
            consts = body.split(";", 1)[0]
            consts = re.sub(r"\([^()]*(?:\([^()]*\)[^()]*)*\)", "", consts)
            consts = re.sub(r"\{.*?\}", "", consts, flags=re.S)
            # an enum without members has no ";" after its constants: they end at its closing brace
            consts = consts.split("}", 1)[0]
            self.enum_constants = [c.strip() for c in consts.split(",") if re.fullmatch(r"[A-Z_][A-Z0-9_]*", c.strip())]
        else:
            depth = 0
            for line in body.splitlines():
                if depth == 0 and "transient" not in line and " static " not in f" {line} ":
                    match = FIELD_RE.match(line)
                    if match and "(" not in match.group(1):
                        self.fields.append((match.group(1), match.group(2)))
                depth += line.count("{") - line.count("}")

    def resolve(self, simple: str) -> str | None:
        if "." in simple and simple.split(".")[0][0].isupper():
            outer, nested = simple.split(".", 1)
            outer_fqcn = self.resolve(outer)
            return f"{outer_fqcn}${nested}" if outer_fqcn else None
        if "." in simple:
            return simple
        if simple in self.imports:
            return self.imports[simple]
        same = f"{self.package}.{simple}"
        if find_source(same):
            return same
        for package in self.wildcards:
            if find_source(f"{package}.{simple}"):
                return f"{package}.{simple}"
        if simple.split(".")[-1] in self.nested_enums:
            return f"{self.fqcn}${simple.split('.')[-1]}"
        return None


class Generator:
    def __init__(self):
        self.classes: dict[str, JavaClass] = {}
        self.queue: list[str] = []
        self.nested: dict[str, list[str]] = {}

    def want(self, fqcn: str | None) -> str | None:
        if not fqcn or not fqcn.startswith(GENERATE_PACKAGES):
            return None
        if "$" in fqcn:
            outer, nested = fqcn.split("$")
            name = outer.rsplit(".", 1)[1] + nested
            self.nested[name] = self.classes[outer].nested_enums[nested] if outer in self.classes else []
            return name
        if fqcn not in self.classes:
            path = find_source(fqcn)
            if not path:
                return None
            self.classes[fqcn] = JavaClass(fqcn, path)
            self.queue.append(fqcn)
        return self.classes[fqcn].name

    def is_map_class(self, fqcn) -> bool:
        cls = self.classes.get(fqcn) if fqcn else None
        if not cls or not cls.extends:
            return False
        return cls.extends.rsplit(".", 1)[-1] in MAPS

    def ts_type(self, java: str, owner: JavaClass) -> str:
        java = java.strip()
        if java.endswith("[]"):
            return f"{self.ts_type(java[:-2], owner)}[]"
        generic = re.match(r"([\w.]+)<(.*)>$", java)
        if generic:
            base, inner = generic.group(1).rsplit(".", 1)[-1], split_generic(generic.group(2))
            if base in COLLECTIONS and inner:
                return f"{self.ts_type(inner[0], owner)}[]"
            if base in MAPS and len(inner) == 2:
                return f"Record<string, {self.ts_type(inner[1], owner)}>"
            if base == "Optional" and inner:
                return f"{self.ts_type(inner[0], owner)} | null"
            java = generic.group(1)
        simple = java.rsplit(".", 1)[-1]
        if simple in STRING_LIKE:
            return "string"
        if simple in NUMBER_LIKE:
            return "number"
        if simple in {"boolean", "Boolean"}:
            return "boolean"
        if simple == "Object":
            return "unknown"
        name = self.want(owner.resolve(java))
        return name or "unknown"

    def run(self) -> str:
        for fqcn in ENTRY_CLASSES:
            if not self.want(fqcn):
                print(f"warning: entry class not found: {fqcn}", file=sys.stderr)
        while self.queue:
            cls = self.classes[self.queue.pop(0)]
            if cls.extends:
                self.want(cls.resolve(cls.extends))
            for java_type, _ in cls.fields:
                self.ts_type(java_type, cls)
            if cls.extends_generic:
                for part in split_generic(cls.extends_generic.strip()[1:-1]):
                    self.ts_type(part, cls)
        out = ["// Generated by tools/gen-ui-types.py from the engine sources. Do not edit by hand.",
               "/* eslint-disable */", ""]
        seen_names: set[str] = set()
        for fqcn in sorted(self.classes, key=lambda c: self.classes[c].name):
            cls = self.classes[fqcn]
            if cls.name in seen_names:
                continue
            seen_names.add(cls.name)
            out.append(f"/** {fqcn} */")
            if cls.kind == "enum":
                values = " | ".join(f"'{c}'" for c in cls.enum_constants) or "string"
                out.append(f"export type {cls.name} = {values};")
            elif cls.kind == "interface":
                out.append(f"export type {cls.name} = Record<string, unknown>;")
            else:
                parents = []
                base = cls.extends.rsplit(".", 1)[-1] if cls.extends else None
                if base in MAPS and cls.extends_generic:
                    inner = split_generic(cls.extends_generic.strip()[1:-1])
                    out.append(f"export type {cls.name} = Record<string, {self.ts_type(inner[1], cls)}>;")
                    out.append("")
                    continue
                if base in COLLECTIONS and cls.extends_generic:
                    inner = split_generic(cls.extends_generic.strip()[1:-1])
                    out.append(f"export type {cls.name} = {self.ts_type(inner[0], cls)}[];")
                    out.append("")
                    continue
                if cls.extends:
                    parent_fqcn = cls.resolve(cls.extends)
                    parent = self.want(parent_fqcn)
                    if parent and self.is_map_class(parent_fqcn) and cls.fields:
                        # the bridge serializes map subclasses with own fields as {fields..., cards: {...}}
                        # (see archmage.bridge.Json), since a plain map encoding would drop the fields
                        out.append(f"export interface {cls.name} {{")
                        for java_type, name in cls.fields:
                            out.append(f"  {name}: {self.ts_type(java_type, cls)};")
                        out.append(f"  cards: {parent};")
                        out.append("}")
                        out.append("")
                        continue
                    if parent:
                        parents.append(parent)
                ext = f" extends {', '.join(parents)}" if parents else ""
                out.append(f"export interface {cls.name}{ext} {{")
                for java_type, name in cls.fields:
                    out.append(f"  {name}: {self.ts_type(java_type, cls)};")
                out.append("}")
            out.append("")
        for name, constants in sorted(self.nested.items()):
            values = " | ".join(f"'{c}'" for c in constants) or "string"
            out.append(f"export type {name} = {values};")
            out.append("")
        return "\n".join(out)


def split_generic(inner: str) -> list[str]:
    parts, depth, current = [], 0, ""
    for ch in inner:
        if ch == "<":
            depth += 1
        elif ch == ">":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append(current.strip())
            current = ""
        else:
            current += ch
    if current.strip():
        parts.append(current.strip())
    return [p.replace("? extends ", "") for p in parts]


if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(Generator().run(), encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}")
