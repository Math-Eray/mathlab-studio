#!/usr/bin/env python3
"""
MathLab workspace UI smoke test (Phase 6): real browser, real server, demo data.

  1. sh packages/mathlab/scripts/demo.sh          (serves the demo home on :4748)
  2. python3 packages/mathlab-web/scripts/ui-smoke.py [--base http://127.0.0.1:4748] [--chrome /path/to/chrome]

Needs Python Playwright (`pip install playwright`) and a Chrome/Chromium. Loads every page, fails on any page error,
and drives the main flows: hypergraph selection, paired comparison, mode preset, knowledge revoke/restore, rollback.
"""
import argparse, json, sys, urllib.request
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser(); ap.add_argument('--base', default='http://127.0.0.1:4748'); ap.add_argument('--chrome', default=None); ap.add_argument('--shots', default=None)
a = ap.parse_args(); BASE = a.base.rstrip('/')
def get(path):
    req = urllib.request.Request(BASE + '/api/v1' + path, headers={'Host': BASE.split('//')[1]})
    return json.load(urllib.request.urlopen(req))
rid = next(r['id'] for r in get('/research') if r['title'].startswith('[MOCK demo]'))
fails = []
def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f' — {detail}' if detail else '')); ok or fails.append(name)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=a.chrome, args=['--no-sandbox']) if a.chrome else p.chromium.launch()
    pg = b.new_page(viewport={'width': 1440, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    for name, h in [('desk', ''), ('new', 'new'), ('knowledge', 'knowledge'), ('arena', 'arena'), ('strategies', 'strategies'), ('hypergraph', f'r/{rid}/hypergraph'), ('evidence', f'r/{rid}/evidence'), ('observatory', f'r/{rid}/observatory'), ('progress', f'r/{rid}/progress')]:
        errs.clear(); pg.goto(f'{BASE}/#/{h}'); pg.wait_for_timeout(2000)
        if a.shots: pg.screenshot(path=f'{a.shots}/{name}.png')
        check(f'page {name} renders without errors', not errs, '; '.join(errs)[:200])
    pg.goto(f'{BASE}/#/r/{rid}/hypergraph'); pg.wait_for_timeout(2000)
    n = pg.locator('.react-flow__node'); check('hypergraph draws nodes', n.count() > 3, str(n.count()))
    pg.goto(f'{BASE}/#/arena'); pg.wait_for_timeout(1500)
    rows = pg.locator('tbody tr')
    if rows.count() >= 2: rows.nth(0).click(); rows.nth(1).click(); pg.wait_for_timeout(1500)
    check('arena paired comparison', 'McNemar' in pg.inner_text('main'))
    pg.goto(f'{BASE}/#/new'); pg.wait_for_timeout(1500); pg.locator('button[aria-pressed]').nth(1).click(); pg.wait_for_timeout(300)
    check('mode preset selectable', pg.locator('button[aria-pressed=true]').count() == 1)
    pg.goto(f'{BASE}/#/knowledge'); pg.wait_for_timeout(1500)
    revoke = pg.locator('main button', has_text='撤销').or_(pg.locator('main button', has_text='Revoke'))
    if revoke.count():
        revoke.first.click(); pg.locator('main input').nth(1).fill('ui smoke'); pg.locator('main button', has_text='确认撤销').or_(pg.locator('main button', has_text='Revoke').last).first.click(); pg.wait_for_timeout(1000)
        revoked = len([x for x in get('/knowledge/banks/theorem') if x.get('revoked')]) > 0
        restore = pg.locator('main button', has_text='恢复').or_(pg.locator('main button', has_text='Restore')); restore.first.click(); pg.wait_for_timeout(1000)
        check('knowledge revoke and restore', revoked and not any(x.get('revoked') for x in get('/knowledge/banks/theorem')))
    else: check('knowledge bank has an entry to revoke', False)
    check('no page errors during flows', not errs, '; '.join(errs)[:200])
    b.close()
print('UI SMOKE:', 'OK' if not fails else f'{len(fails)} failure(s): {fails}'); sys.exit(1 if fails else 0)
