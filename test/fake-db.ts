// Minimal in-memory stand-in for the supabase-js query builder — only the calls the poll engine makes.
type Row = Record<string, any>;
export class FakeDb {
  tables: Record<string, Row[]> = {};
  failUpserts: Record<string, number> = {}; // table -> next N upserts return an error (flaky DB write)
  t(name: string) { return (this.tables[name] ||= []); }
  from(name: string) { return new Q(this, name); }
}
class Q { // thenable: `await q` runs the query
  private preds: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private payload: any; private conflict: string[] = []; private ignoreDup = false;
  private one = false; private lim = Infinity; private head = false;
  constructor(private db: FakeDb, private name: string) {}
  select(_c?: string, o?: { head?: boolean }) { if (this.op === 'select') this.head = !!o?.head; return this; }
  insert(v: Row) { this.op = 'insert'; this.payload = v; return this; }
  upsert(v: Row, o?: { onConflict?: string; ignoreDuplicates?: boolean }) { this.op = 'upsert'; this.payload = v; this.conflict = (o?.onConflict || 'id').split(','); this.ignoreDup = !!o?.ignoreDuplicates; return this; }
  update(v: Row) { this.op = 'update'; this.payload = v; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(k: string, v: any) { this.preds.push((r) => r[k] === v); return this; }
  neq(k: string, v: any) { this.preds.push((r) => r[k] !== v); return this; }
  lt(k: string, v: any) { this.preds.push((r) => r[k] < v); return this; }
  lte(k: string, v: any) { this.preds.push((r) => r[k] <= v); return this; }
  gte(k: string, v: any) { this.preds.push((r) => r[k] >= v); return this; }
  in(k: string, vs: any[]) { this.preds.push((r) => vs.includes(r[k])); return this; }
  like(k: string, pat: string) { const re = new RegExp('^' + pat.replace(/%/g, '.*') + '$'); this.preds.push((r) => re.test(String(r[k]))); return this; }
  not(k: string, _op: string, list: string) { const vs = list.replace(/[()]/g, '').split(',').map(Number); this.preds.push((r) => !vs.includes(r[k])); return this; }
  or() { return this; }
  order() { return this; }
  limit(n: number) { this.lim = n; return this; }
  maybeSingle() { this.one = true; return this; }
  single() { this.one = true; return this; }
  then<A, B>(ok?: ((v: any) => A) | null, bad?: ((e: any) => B) | null) { return Promise.resolve(this.run()).then(ok, bad); }
  private run() {
    const rows = this.db.t(this.name);
    const match = (r: Row) => this.preds.every((p) => p(r));
    if (this.op === 'insert') { rows.push({ id: rows.length + 1, ts: new Date().toISOString(), ...this.payload }); return { data: null, error: null }; }
    if (this.op === 'upsert') {
      if ((this.db.failUpserts[this.name] ?? 0) > 0) { this.db.failUpserts[this.name]--; return { data: null, error: { message: 'simulated write failure' } }; }
      const hit = rows.find((r) => this.conflict.every((k) => r[k] === this.payload[k]));
      if (hit) { if (!this.ignoreDup) Object.assign(hit, this.payload); } else rows.push({ ...this.payload });
      return { data: null, error: null };
    }
    if (this.op === 'update') { const hits = rows.filter(match); hits.forEach((r) => Object.assign(r, this.payload)); return { data: hits, error: null }; }
    if (this.op === 'delete') { this.db.tables[this.name] = rows.filter((r) => !match(r)); return { data: null, error: null }; }
    const out = rows.filter(match).slice(0, this.lim);
    return { data: this.one ? out[0] ?? null : out, error: null, count: out.length };
  }
}
