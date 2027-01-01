// A stand-in for Cloudflare D1, for tests.
import { DatabaseSync } from 'node:sqlite'

export function database(file = ':memory:') {
  const sqlite = new DatabaseSync(file)
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => {
      const { changes, lastInsertRowid } = sqlite.prepare(sql).run(...args)
      return { meta: { changes, last_row_id: Number(lastInsertRowid) } }
    }
  })
  return { prepare: statement, batch: async list => {
    const results = []
    for (const one of list) results.push(await one.run())
    return results
  } }
}
