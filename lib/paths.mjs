import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isSea } from 'node:sea'
export const base = isSea()
  ? dirname(process.execPath)
  : resolve(dirname(fileURLToPath(import.meta.url)), '..')
