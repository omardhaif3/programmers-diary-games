#!/usr/bin/env python3
"""Keep every copy of the «أذكى مدينة» question bank in sync.

Canonical source: client/src/questions.ts (BANK_TUPLES between the
QUESTION_BANK markers). This script:
  1. copies it to server/src/questions.ts (Muse artifact server), and
  2. injects the bank as JSON into the plain-JS backends
     (vercel-export/api/actions.js and worker/src/index.js) between their
     QUESTION_BANK markers.

Run after editing the bank:  python3 scripts/sync-questions.py
Then sync the changed files to ~/workspace/games-platform/ as usual.
"""
import json
import pathlib
import re
import shutil

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "client/src/questions.ts"


def load_bank() -> list[dict]:
    text = SRC.read_text()
    m = re.search(
        r"// <QUESTION_BANK>\nconst BANK_TUPLES: BankTuple\[\] = \[(.*?)\n\];\n// </QUESTION_BANK>",
        text,
        re.S,
    )
    if not m:
        raise SystemExit("BANK_TUPLES markers not found in client/src/questions.ts")
    body = "\n".join(
        line for line in m.group(1).splitlines() if not line.strip().startswith("//")
    )
    body = re.sub(r",(\s*\])", r"\1", "[" + body + "\n]")
    tuples = json.loads(body)
    bank = [
        {
            "id": t[0],
            "category": t[1],
            "difficulty": t[2],
            "ar": t[3],
            "en": t[4],
            "optionsAr": t[5],
            "optionsEn": t[6],
            "correct": t[7],
        }
        for t in tuples
    ]
    ids = [q["id"] for q in bank]
    assert len(ids) == len(set(ids)), "duplicate question ids"
    for q in bank:
        assert len(q["optionsAr"]) == 4 and len(q["optionsEn"]) == 4, q["id"]
        assert 0 <= q["correct"] <= 3, q["id"]
    return bank


def inject(path: pathlib.Path, bank: list[dict]) -> None:
    text = path.read_text()
    payload = json.dumps(bank, ensure_ascii=False, separators=(",", ":"))
    new, n = re.subn(
        r"(// <QUESTION_BANK>\n)const QUESTION_BANK = .*?;\n(// </QUESTION_BANK>)",
        lambda m: f"{m.group(1)}const QUESTION_BANK = {payload};\n{m.group(2)}",
        text,
        count=1,
        flags=re.S,
    )
    if n != 1:
        raise SystemExit(f"QUESTION_BANK markers not found in {path}")
    path.write_text(new)
    print(f"injected {len(bank)} questions into {path.relative_to(ROOT)}")


def main() -> None:
    bank = load_bank()
    shutil.copyfile(SRC, ROOT / "server/src/questions.ts")
    print(f"copied questions.ts to server/src ({len(bank)} questions)")
    inject(ROOT / "vercel-export/api/actions.js", bank)
    inject(ROOT / "worker/src/index.js", bank)


if __name__ == "__main__":
    main()
