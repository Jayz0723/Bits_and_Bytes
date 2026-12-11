"""Local store administration. Run on the host computer, never exposed over HTTP."""

import argparse
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_DB = Path(__file__).resolve().parents[1] / "data" / "store.sqlite"
parser = argparse.ArgumentParser(description="Inspect and maintain the central store database.")
parser.add_argument("--database", type=Path, default=DEFAULT_DB)
sub = parser.add_subparsers(dest="command", required=True)
sub.add_parser("summary")
sub.add_parser("orders")
sub.add_parser("users")
sub.add_parser("activity")
sub.add_parser("returns")
sub.add_parser("messages")
for action in ["grant-owner", "revoke-owner"]:
    owner = sub.add_parser(action, help="Manage owner access locally on the host computer.")
    owner.add_argument("email")
backup = sub.add_parser("backup")
backup.add_argument("destination", type=Path)
advance = sub.add_parser("advance-order")
advance.add_argument("order_id")
advance.add_argument(
    "--confirm", action="store_true", help="Confirm the next fulfillment step actually happened."
)
paid = sub.add_parser("confirm-payment")
paid.add_argument("order_id")
paid.add_argument(
    "--reference",
    required=True,
    help="Actual payment/cash confirmation reference; never card numbers or security codes.",
)
args = parser.parse_args()
if not args.database.is_file():
    parser.error("Database not found. Start the store server first or specify --database.")
with sqlite3.connect(str(args.database), timeout=15) as db:
    db.row_factory = sqlite3.Row
    if args.command in ["grant-owner", "revoke-owner"]:
        user = db.execute(
            "SELECT id FROM users WHERE email=?", (args.email.strip().lower(),)
        ).fetchone()
        if not user:
            parser.error("Register this email on the website first.")
        db.execute(
            "CREATE TABLE IF NOT EXISTS owner_accounts (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE)"
        )
        if args.command == "grant-owner":
            db.execute("INSERT OR IGNORE INTO owner_accounts VALUES(?)", (user["id"],))
        else:
            db.execute("DELETE FROM owner_accounts WHERE user_id=?", (user["id"],))
        db.execute(
            "INSERT INTO activity_records(user_id,action,created_at) VALUES(?,?,?)",
            (user["id"], "owner." + args.command, datetime.now(timezone.utc).isoformat()),
        )
        print("Owner access updated for", args.email.strip().lower())
    elif args.command == "summary":
        for table in [
            "users",
            "orders",
            "address_books",
            "chat_records",
            "activity_records",
            "return_requests",
            "support_messages",
        ]:
            print(f"{table}: {db.execute('SELECT COUNT(*) FROM ' + table).fetchone()[0]}")
    elif args.command == "users":
        for row in db.execute("SELECT id,name,email FROM users ORDER BY id"):
            print(json.dumps(dict(row), ensure_ascii=False))
    elif args.command == "orders":
        for row in db.execute("SELECT body FROM orders ORDER BY created_at DESC"):
            order = json.loads(row["body"])
            print(
                json.dumps(
                    {
                        k: order[k]
                        for k in [
                            "id",
                            "accountEmail",
                            "createdAt",
                            "total",
                            "paymentStatus",
                            "events",
                        ]
                    },
                    ensure_ascii=False,
                )
            )
    elif args.command == "activity":
        for row in db.execute("SELECT * FROM activity_records ORDER BY id DESC LIMIT 100"):
            print(json.dumps(dict(row), ensure_ascii=False))
    elif args.command == "messages":
        # Attachments stay in the protected browser view; do not print encoded photos.
        for row in db.execute(
            "SELECT id,name,email,topic,message,created_at FROM support_messages ORDER BY created_at DESC LIMIT 100"
        ):
            print(json.dumps(dict(row), ensure_ascii=False))
    elif args.command == "returns":
        for row in db.execute("SELECT body FROM return_requests ORDER BY created_at DESC"):
            print(row["body"])
    elif args.command == "backup":
        if args.destination.exists() or args.destination.resolve() == args.database.resolve():
            parser.error("Choose a new backup file; existing files are not overwritten.")
        args.destination.parent.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(str(args.destination)) as target:
            db.backup(target)
        print("Consistent SQLite backup saved:", args.destination)
    else:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT user_id,body FROM orders WHERE id=?", (args.order_id,)).fetchone()
        if not row:
            parser.error("Order not found.")
        order = json.loads(row["body"])
        now = datetime.now(timezone.utc).isoformat()
        if args.command == "advance-order":
            if not args.confirm:
                parser.error(
                    "Use --confirm only after the next fulfillment step actually happened."
                )
            step = len(order["events"])
            if step >= 5:
                parser.error("This order is already complete.")
            order["events"].append({"step": step, "time": now})
        else:
            if not 3 <= len(args.reference.strip()) <= 100:
                parser.error("Use a confirmation reference of 3 to 100 characters.")
            order["paymentStatus"] = "Paid"
            order["paymentReference"] = args.reference.strip()
        db.execute(
            "UPDATE orders SET body=? WHERE id=?",
            (json.dumps(order, ensure_ascii=False), args.order_id),
        )
        db.execute(
            "INSERT INTO activity_records(user_id,action,created_at) VALUES(?,?,?)",
            (row["user_id"], "owner." + args.command, now),
        )
        print("Updated", args.order_id)
