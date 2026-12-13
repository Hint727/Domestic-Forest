"""Offline verification; never reads a production database."""
import pathlib
import sqlite3

directory = pathlib.Path(__file__).parent / 'domestic-migrations'
db = sqlite3.connect(':memory:')
db.execute('PRAGMA foreign_keys=ON')
db.execute('CREATE TABLE d1_migrations(name TEXT UNIQUE)')
files = sorted(directory.glob('*.sql'))
for _ in range(2):
    for file in files:
        if db.execute('SELECT 1 FROM d1_migrations WHERE name=?', (file.name,)).fetchone():
            continue
        db.executescript(file.read_text(encoding='utf-8-sig'))
        db.execute('INSERT INTO d1_migrations VALUES(?)', (file.name,))
for table in ['users', 'orders', 'sessions', 'inventory', 'payment_channels', 'products']:
    assert db.execute(f'SELECT count(*) FROM {table}').fetchone()[0] == 0, table
assert db.execute("SELECT count(*) FROM categories WHERE is_deleted=0").fetchone()[0] > 0
assert db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
assert not db.execute('PRAGMA foreign_key_check').fetchall()
print(f'PASS: {len(files)} migrations, tracked replay, empty sensitive/product tables and restored category seeds, integrity and foreign keys')
