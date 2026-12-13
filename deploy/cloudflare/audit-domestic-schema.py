"""Compile Worker SQL against the migrated domestic schema, offline only."""
import json
import pathlib
import re
import runpy
import sqlite3
import subprocess

root = pathlib.Path(__file__).resolve().parents[2]
db = runpy.run_path(str(pathlib.Path(__file__).with_name('verify-domestic-db.py')))['db']
# Independent compatibility check against the source schema and historical migrations.
reference = sqlite3.connect(':memory:')
reference.executescript((root / 'deploy/cloudflare/schema.sql').read_text(encoding='utf-8-sig'))
for file in sorted((root / 'deploy/cloudflare/migrations').glob('*.sql')):
    sql = file.read_text(encoding='utf-8-sig')
    def omit_existing(match):
        table, column = match.group(1, 2)
        columns = {row[1] for row in reference.execute(f'PRAGMA table_info({table})')}
        return '' if column in columns else match.group(0)
    sql = re.sub(r'ALTER TABLE (\w+) ADD COLUMN (\w+)\b[^;]*;', omit_existing, sql, flags=re.I)
    reference.executescript(sql)
tables = [row[0] for row in reference.execute("SELECT name FROM sqlite_master WHERE type='table'")]
for table in tables:
    expected = {row[1]: (row[2], row[3], row[5]) for row in reference.execute(f'PRAGMA table_info({table})')}
    actual = {row[1]: (row[2], row[3], row[5]) for row in db.execute(f'PRAGMA table_info({table})')}
    assert actual == expected, f'Schema mismatch: {table}'
print(f'PASS: {len(tables)} tables match reference columns, types, nullability and primary keys')

extract = r'''
const fs=require('fs'),path=require('path');
const ts=require('./apps/worker/node_modules/typescript');
const out=[],dynamic=[];
for(const file of fs.readdirSync('apps/worker/src').filter(f=>f.endsWith('.ts'))){
 const text=fs.readFileSync(path.join('apps/worker/src',file),'utf8');
 const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
 function visit(n){
  if((ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n))&&/^\s*(SELECT|INSERT|UPDATE|DELETE|WITH)\s+\S/i.test(n.text))
   out.push({file,line:ast.getLineAndCharacterOfPosition(n.pos).line+1,sql:n.text});
  if(ts.isTemplateExpression(n)&&/^\s*(SELECT|INSERT|UPDATE|DELETE|WITH)\s+\S/i.test(n.head.text)){
   let sql=n.head.text;
   for(const span of n.templateSpans){
    const expr=span.expression.getText(ast);
    let replacement;
    if(expr==='placeholders')replacement='?';
    else if(expr==='where')replacement=/FROM users\s*$/i.test(sql)?'WHERE 1=1':/WHERE\s*$/i.test(sql)?'1=1':'';
    else if(expr.includes('includeDisabled'))replacement='AND is_enabled=1 AND equivalence_confirmed=1';
    else throw Error(`Unreviewed dynamic SQL: ${file}: ${expr}`);
    sql+=replacement+span.literal.text;
   }
   out.push({file,line:ast.getLineAndCharacterOfPosition(n.pos).line+1,sql});
   dynamic.push({file,sql});
  }
  ts.forEachChild(n,visit);
 }
 visit(ast);
}
process.stdout.write(JSON.stringify({queries:out,dynamic}));
'''
result = subprocess.run(['node', '-e', extract], cwd=root, check=True, capture_output=True, encoding='utf-8')
queries = json.loads(result.stdout)
errors = []
for query in queries['queries']:
    try:
        try:
            db.execute('EXPLAIN ' + query['sql'])
        except sqlite3.ProgrammingError as error:
            count = re.search(r'uses (\d+)', str(error))
            if not count:
                raise
            db.execute('EXPLAIN ' + query['sql'], [None] * int(count.group(1)))
    except sqlite3.Error as error:
        errors.append(f"{query['file']}:{query['line']}: {error}")
assert not errors, '\n'.join(errors)
print(f"PASS: {len(queries['queries'])} Worker SQL expressions compile, including {len(queries['dynamic'])} reviewed dynamic templates")
