import { invoke } from '@tauri-apps/api/core'
import { readError } from '../errors'

/** Calls a Rust command. Its `{ code, status }` failure becomes an AppError. */
export async function run<T = void>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args)
  } catch (error) {
    throw readError(error)
  }
}
