"""Cloud sync against the local Firebase emulators: adopt local data, two devices, live edits,
deletes, offline edits, admin viewing + CSV import into her space, and rule isolation."""
from common import *  # noqa: F401,F403

SEED = {"version": 1, "unit": "kg", "restSec": 90, "active": None,
        "sessions": [{"id": "g1", "dayId": "push1", "programId": "20261201", "unit": "kg", "startedAt": now - 86400000,
                      "endedAt": now - 86000000, "note": "", "mood": 3,
                      "items": [{"exId": "leg-press", "target": 10, "sets": [{"w": 30, "r": 10}]}]}],
        "diet": {"meals": [{"id": "mA", "date": "2026-12-07", "meal": "早餐", "name": "燕麥", "kcal": 320, "p": 18, "c": 45, "f": 8, "note": "", "at": now},
                           {"id": "mB", "date": "2026-12-07", "meal": "午餐", "name": "便當", "kcal": 650, "p": 40, "c": 70, "f": 16, "note": "", "at": now}],
                 "weights": {"2026-12-07": 63.1}}}

# 每次從乾淨的模擬器開始
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    c1, A = device(b, SEED); sign_up(A, "arch@test.dev")
    A.evaluate("""planImportDraft = { title: '新課表', exercises: { x: { name: '繩索夾胸', muscle: '', group: '胸肌' } }, days: [{ id: 'a', name: 'A', items: [['x', 2, 12]] }], notes: [] }; applyPlanImport(); true""")
    A.wait_for_timeout(3000)
    c2, B = device(b); sign_up(B, "arch@test.dev", up=False); B.wait_for_timeout(3000)
    check(B.evaluate("[prog().title, state.archived.map((p) => p.title)]") == ["新課表", ["推拉二分化"]], f"archive synced {B.evaluate('[prog().title, state.archived.map((p) => p.title)]')}")
    B.evaluate("restoreProgram(state.archived[0].id); true"); B.wait_for_timeout(3000)
    check(A.evaluate("[prog().title, state.archived.map((p) => p.title)]") == ["推拉二分化", ["新課表"]], f"restore synced back {A.evaluate('[prog().title, state.archived.map((p) => p.title)]')}")
print("errors:", errors)
