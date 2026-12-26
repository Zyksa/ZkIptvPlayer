// Preparing the player: installing FFmpeg, which most videos need. Never starts without the user asking for it.
import { computed, readonly, ref, shallowReadonly, shallowRef } from 'vue'
import type { FfmpegStatus } from '@/contracts'
import { getPlatform } from '@/platform'

/** Megabytes, rounded up from what the download of each system really weighs. */
export const PLAYER_SIZE_MB = 120
const POLL_MS = 500
/** For the computer, not for an account: it is about a program. */
const PUT_OFF_KEY = 'zkplayer.player-setup'
const RUNNING: readonly FfmpegStatus['phase'][] = ['preparing', 'downloading', 'verifying', 'extracting', 'installing']

const status = shallowRef<FfmpegStatus | null>(null)
const isOpen = ref(false)
const putOff = ref(wasPutOff())

/** null until it is known. */
export const playerSetup = shallowReadonly(status)
export const isPreparing = computed(() => status.value !== null && RUNNING.includes(status.value.phase))
/** The question was answered with "Plus tard". It is not asked again. */
export const isPutOff = readonly(putOff)
/** The window that shows the progress. */
export const isPlayerSetupOpen = isOpen

function wasPutOff(): boolean {
  try {
    return localStorage.getItem(PUT_OFF_KEY) === 'later'
  } catch {
    return false
  }
}

export function putOffPlayerSetup(): void {
  rememberPutOff(true)
  isOpen.value = false
}

function rememberPutOff(value: boolean) {
  putOff.value = value
  try {
    if (value) localStorage.setItem(PUT_OFF_KEY, 'later')
    else localStorage.removeItem(PUT_OFF_KEY)
  } catch {
    // Not kept: the question comes back next time.
  }
}

async function read(): Promise<void> {
  const next = await getPlatform().desktop?.ffmpegStatus().catch(() => null)
  if (next) status.value = next
}

/** To be called at startup. Follows a preparation that is already running. */
export async function checkPlayerSetup(): Promise<void> {
  await read()
  if (isPreparing.value) void preparePlayer()
}

let current: Promise<boolean> | null = null

/** true once the player is ready. Never rejects: the reason of a failure is in `playerSetup`. */
export function preparePlayer(): Promise<boolean> {
  current ??= run().finally(() => { current = null })
  return current
}

async function run(): Promise<boolean> {
  const { desktop } = getPlatform()
  if (!desktop) return false
  // Asked for after all: a failure has to be said.
  rememberPutOff(false)
  const before = status.value
  if (!isPreparing.value) {
    status.value = { available: false, version: null, phase: 'preparing', downloadedBytes: 0, totalBytes: 0, error: null }
  }
  let isOver = false
  const timer = setInterval(async () => {
    const next = await desktop.ffmpegStatus().catch(() => null)
    // The answer to a question asked before the end would bring the progress back.
    if (next && !isOver && RUNNING.includes(next.phase)) status.value = next
  }, POLL_MS)
  try {
    await desktop.ensureFfmpeg()
    isOver = true
    await read()
    return status.value?.available ?? false
  } catch {
    isOver = true
    const next = await desktop.ffmpegStatus().catch(() => null)
    const known = next ?? before
    status.value = {
      available: known?.available ?? false, version: known?.version ?? null, phase: 'error',
      downloadedBytes: 0, totalBytes: 0, error: next?.error ?? null,
    }
    return false
  } finally {
    clearInterval(timer)
  }
}

/** Starts the preparation if needed, and shows where it is. */
export function openPlayerSetup(): void {
  isOpen.value = true
  if (!status.value?.available) void preparePlayer()
}
