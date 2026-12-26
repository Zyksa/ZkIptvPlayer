// @ts-check

/** @import { AppErrorCode } from '../src/contracts/errors' */

/**
 * An error the interface knows how to explain. Its message is the code alone:
 * an address or a password must never end up in a log or in an answer.
 * @param {AppErrorCode} code
 * @param {number} [status] HTTP status answered by the provider.
 */
export function appError(code, status) {
  return Object.assign(new Error(code), { code, status })
}
