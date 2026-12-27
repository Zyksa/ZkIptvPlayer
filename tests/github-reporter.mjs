// @ts-check
// Shows each failure of `node --test` on the page of the run and of the pull request, as Vitest does by itself.
// Used by ci.yml, next to the usual report.

import { inspect } from 'node:util'

/** Signs that would end a command of GitHub Actions. @param {string} text */
const escape = (text) => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
/** @param {string} text */
const escapeProperty = (text) => escape(text).replace(/:/g, '%3A').replace(/,/g, '%2C')

/** @param {AsyncIterable<import('node:test/reporters').TestEvent>} events */
export default async function* report(events) {
  for await (const { type, data } of events) {
    if (type !== 'test:fail') continue
    const error = /** @type {Error & { failureType?: string }} */ (data.details.error)
    // A file or a group only repeats the failure of its tests.
    if (error.failureType === 'subtestsFailed') continue
    const reason = inspect(error.cause ?? error, { breakLength: 120 }).slice(0, 3_000)
    yield `::error title=${escapeProperty(data.name)}::${escape(reason)}\n`
  }
}
