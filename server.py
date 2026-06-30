import json
import sqlite3
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse


ROOT = Path(__file__).resolve().parent
DB_PATH = ROOT / "inventory.db"


DEFAULT_INVENTORIES = [
    ("main", "Main Inventory", "Main", "Main Branch", "Primary Warehouse"),
    ("shop-1", "Shop Inventory", "Shop", "Shop", "Selling Area"),
]

DEFAULT_PRODUCTS = [
    ("main", "Sealant", "SEA-001", "Sealant", 50, 10, "Main Stock", 150, 150, "Main Inventory"),
    ("main", "Tube 250x17", "TUB-25017", "Tube", 50, 10, "Main Stock", 200, 200, "Main Inventory"),
    ("main", "Tube 300x17", "TUB-30017", "Tube", 50, 10, "Main Stock", 200, 200, "Main Inventory"),
]


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS inventories (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                type TEXT NOT NULL,
                owner TEXT NOT NULL,
                location TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS products (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                inventory_id TEXT NOT NULL,
                name TEXT NOT NULL,
                sku TEXT NOT NULL,
                category TEXT NOT NULL,
                stock INTEGER NOT NULL DEFAULT 0,
                reorder_point INTEGER NOT NULL DEFAULT 0,
                supplier TEXT NOT NULL,
                cost REAL NOT NULL DEFAULT 0,
                selling_price REAL NOT NULL DEFAULT 0,
                location TEXT NOT NULL,
                FOREIGN KEY (inventory_id) REFERENCES inventories(id)
            );

            CREATE TABLE IF NOT EXISTS transfer_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                product_name TEXT NOT NULL,
                sku TEXT NOT NULL,
                quantity INTEGER NOT NULL,
                cost REAL NOT NULL,
                selling_price REAL NOT NULL,
                expected_income REAL NOT NULL,
                expected_profit REAL NOT NULL,
                from_inventory_id TEXT NOT NULL,
                to_inventory_id TEXT NOT NULL,
                destination_name TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                FOREIGN KEY (from_inventory_id) REFERENCES inventories(id),
                FOREIGN KEY (to_inventory_id) REFERENCES inventories(id)
            );
            """
        )

        count = conn.execute("SELECT COUNT(*) AS count FROM inventories").fetchone()["count"]
        if count == 0:
            conn.executemany(
                "INSERT INTO inventories (id, name, type, owner, location) VALUES (?, ?, ?, ?, ?)",
                DEFAULT_INVENTORIES,
            )
            conn.executemany(
                """
                INSERT INTO products (
                    inventory_id, name, sku, category, stock, reorder_point,
                    supplier, cost, selling_price, location
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                DEFAULT_PRODUCTS,
            )


def product_from_row(row):
    return {
        "dbId": row["id"],
        "name": row["name"],
        "sku": row["sku"],
        "category": row["category"],
        "stock": row["stock"],
        "reorder": row["reorder_point"],
        "supplier": row["supplier"],
        "cost": row["cost"],
        "sellingPrice": row["selling_price"],
        "location": row["location"],
    }


def get_state():
    with get_db() as conn:
        inventory_rows = conn.execute(
            "SELECT id, name, type, owner, location FROM inventories ORDER BY id = 'main' DESC, name"
        ).fetchall()
        product_rows = conn.execute(
            """
            SELECT id, inventory_id, name, sku, category, stock, reorder_point,
                   supplier, cost, selling_price, location
            FROM products
            ORDER BY id
            """
        ).fetchall()
        transfer_rows = conn.execute(
            """
            SELECT product_name, sku, quantity, cost, selling_price, expected_income,
                   expected_profit, destination_name, created_at
            FROM transfer_history
            ORDER BY id DESC
            """
        ).fetchall()

    products_by_inventory = {}
    for row in product_rows:
        products_by_inventory.setdefault(row["inventory_id"], []).append(product_from_row(row))

    inventories = []
    for row in inventory_rows:
        inventories.append(
            {
                "id": row["id"],
                "name": row["name"],
                "type": row["type"],
                "owner": row["owner"],
                "location": row["location"],
                "products": products_by_inventory.get(row["id"], []),
            }
        )

    transfer_history = [
        {
            "productName": row["product_name"],
            "sku": row["sku"],
            "quantity": row["quantity"],
            "cost": row["cost"],
            "sellingPrice": row["selling_price"],
            "expectedIncome": row["expected_income"],
            "expectedProfit": row["expected_profit"],
            "destinationName": row["destination_name"],
            "time": row["created_at"],
        }
        for row in transfer_rows
    ]

    return {"inventories": inventories, "transferHistory": transfer_history}


def add_inventory(payload):
    inventory_id = payload.get("id")
    with get_db() as conn:
        conn.execute(
            "INSERT INTO inventories (id, name, type, owner, location) VALUES (?, ?, ?, ?, ?)",
            (
                inventory_id,
                payload["name"],
                payload["type"],
                payload["owner"],
                payload["location"],
            ),
        )
    return get_state()


def add_product(payload):
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO products (
                inventory_id, name, sku, category, stock, reorder_point,
                supplier, cost, selling_price, location
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload["inventoryId"],
                payload["name"],
                payload["sku"],
                payload["category"],
                payload["stock"],
                payload["reorder"],
                payload["supplier"],
                payload["cost"],
                payload.get("sellingPrice", payload["cost"]),
                payload["location"],
            ),
        )
    return get_state()


def update_product(payload):
    with get_db() as conn:
        if "originalSku" not in payload or "inventoryId" not in payload:
            raise ValueError("Missing product identifier.")

        conn.execute(
            """
            UPDATE products
            SET name = ?, sku = ?, category = ?, stock = ?, reorder_point = ?,
                supplier = ?, cost = ?, selling_price = ?, location = ?
            WHERE inventory_id = ? AND sku = ?
            """,
            (
                payload["name"],
                payload["sku"],
                payload["category"],
                payload["stock"],
                payload["reorder"],
                payload["supplier"],
                payload["cost"],
                payload.get("sellingPrice", payload["cost"]),
                payload["location"],
                payload["inventoryId"],
                payload["originalSku"],
            ),
        )
    return get_state()


def delete_product(payload):
    with get_db() as conn:
        if "inventoryId" not in payload or "sku" not in payload:
            raise ValueError("Missing product identifier.")

        conn.execute(
            "DELETE FROM products WHERE inventory_id = ? AND sku = ?",
            (payload["inventoryId"], payload["sku"]),
        )
    return get_state()


def update_inventory(payload):
    with get_db() as conn:
        if "id" not in payload:
            raise ValueError("Missing inventory identifier.")

        conn.execute(
            """
            UPDATE inventories
            SET name = ?, type = ?, owner = ?, location = ?
            WHERE id = ?
            """,
            (
                payload["name"],
                payload["type"],
                payload["owner"],
                payload["location"],
                payload["id"],
            ),
        )
        conn.execute(
            """
            UPDATE products
            SET location = ?
            WHERE inventory_id = ?
            """,
            (payload["location"], payload["id"]),
        )
    return get_state()


def delete_inventory(payload):
    with get_db() as conn:
        if "id" not in payload:
            raise ValueError("Missing inventory identifier.")
        if payload["id"] == "main":
            raise ValueError("Cannot delete main inventory.")

        conn.execute("DELETE FROM products WHERE inventory_id = ?", (payload["id"],))
        conn.execute("DELETE FROM inventories WHERE id = ?", (payload["id"],))
    return get_state()


def transfer_product(payload):
    sku = payload["sku"]
    to_inventory_id = payload["destinationId"]
    quantity = int(payload["quantity"])
    selling_price = float(payload["sellingPrice"])

    with get_db() as conn:
        product = conn.execute(
            "SELECT * FROM products WHERE inventory_id = 'main' AND sku = ?",
            (sku,),
        ).fetchone()
        destination = conn.execute(
            "SELECT * FROM inventories WHERE id = ?",
            (to_inventory_id,),
        ).fetchone()

        if product is None or destination is None:
            raise ValueError("Product or destination inventory was not found.")
        if quantity < 1 or quantity > product["stock"]:
            raise ValueError("Quantity is greater than available Main Inventory stock.")

        conn.execute(
            "UPDATE products SET stock = stock - ? WHERE id = ?",
            (quantity, product["id"]),
        )

        destination_product = conn.execute(
            "SELECT * FROM products WHERE inventory_id = ? AND sku = ?",
            (to_inventory_id, sku),
        ).fetchone()

        if destination_product:
            conn.execute(
                "UPDATE products SET stock = stock + ?, selling_price = ? WHERE id = ?",
                (quantity, selling_price, destination_product["id"]),
            )
        else:
            conn.execute(
                """
                INSERT INTO products (
                    inventory_id, name, sku, category, stock, reorder_point,
                    supplier, cost, selling_price, location
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    to_inventory_id,
                    product["name"],
                    product["sku"],
                    product["category"],
                    quantity,
                    product["reorder_point"],
                    product["supplier"],
                    product["cost"],
                    selling_price,
                    destination["location"],
                ),
            )

        expected_income = quantity * selling_price
        expected_profit = quantity * (selling_price - product["cost"])
        conn.execute(
            """
            INSERT INTO transfer_history (
                product_name, sku, quantity, cost, selling_price, expected_income,
                expected_profit, from_inventory_id, to_inventory_id, destination_name
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, 'main', ?, ?)
            """,
            (
                product["name"],
                product["sku"],
                quantity,
                product["cost"],
                selling_price,
                expected_income,
                expected_profit,
                to_inventory_id,
                destination["name"],
            ),
        )

    return get_state()


class InventoryHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/state":
            self.send_json(get_state())
            return
        return super().do_GET()

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            payload = self.read_json()
            if path == "/api/inventories":
                self.send_json(add_inventory(payload), status=201)
            elif path == "/api/inventories/update":
                self.send_json(update_inventory(payload), status=200)
            elif path == "/api/inventories/delete":
                self.send_json(delete_inventory(payload), status=200)
            elif path == "/api/products":
                self.send_json(add_product(payload), status=201)
            elif path == "/api/products/update":
                self.send_json(update_product(payload), status=200)
            elif path == "/api/products/delete":
                self.send_json(delete_product(payload), status=200)
            elif path == "/api/transfers":
                self.send_json(transfer_product(payload), status=201)
            else:
                self.send_json({"error": "Not found"}, status=404)
        except Exception as exc:
            self.send_json({"error": str(exc)}, status=400)

    def read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length).decode("utf-8")
        return json.loads(body or "{}")

    def send_json(self, payload, status=200):
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    init_db()
    server = ThreadingHTTPServer(("127.0.0.1", 8000), InventoryHandler)
    print("Inventory app running at http://127.0.0.1:8000")
    server.serve_forever()
