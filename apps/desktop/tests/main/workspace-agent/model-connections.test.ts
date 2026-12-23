import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { expect, test } from 'vitest'
import { createDesktopModelConnections, type ModelCredentialEncryption } from '../../../src/main/workspace-agent/model-connections'
import type { AgentModelConnectionInput } from '@tylina/editor-host/agent-models'

const input = { id: null, name: 'Fixture', baseUrl: 'https://example.test/v1', model: 'fixture',
  apiKey: 'synthetic-key-not-for-production', apiProtocol: 'responses',
  images: true, thinking: 'default', keyStorage: 'session' } satisfies AgentModelConnectionInput

// Test only: use actual authenticated encryption; production delegates to Electron safeStorage.
function fixtureCipher(): ModelCredentialEncryption {
  const key = randomBytes(32)
  return {
    available: () => true,
    encrypt(value) {
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv)
      const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), ciphertext])
    },
    decrypt(value) {
      const decipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12))
      decipher.setAuthTag(value.subarray(12, 28))
      return Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString('utf8')
    }
  }
}

test('session key is never persisted; device key is encrypted, bound to endpoint, and rotated atomically', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-model-'))
  const filePath = join(root, 'models.json'), encryption = fixtureCipher()
  const first = createDesktopModelConnections({ filePath, encryption })
  try {
    const saved = await first.api.save(input)
    expect(saved.hasKey).toBe(true)
    expect(saved).not.toHaveProperty('apiKey')
    expect(saved).not.toHaveProperty('encryptedCredential')
    const old = await first.connection(saved.id)
    expect(old.apiKey).toBe(input.apiKey)
    expect(await readFile(filePath, 'utf8')).not.toContain(input.apiKey)
    expect(await readFile(filePath, 'utf8')).not.toContain('encryptedCredential')
    await expect(first.api.save({ ...input, id: saved.id, baseUrl: 'https://other.test', apiKey: undefined })).rejects.toThrow('Enter a key')
    const restartedBefore = createDesktopModelConnections({ filePath, encryption })
    try { expect((await restartedBefore.api.list())[0].hasKey).toBe(false) }
    finally { restartedBefore.dispose() }
    await first.api.save({ ...input, id: saved.id, apiKey: undefined, keyStorage: 'device' })
    expect(old.signal.aborted).toBe(true)
    const encrypted = await readFile(filePath, 'utf8')
    expect(encrypted).not.toContain(input.apiKey)
    expect(encrypted).toContain('encryptedCredential')
    const restarted = createDesktopModelConnections({ filePath, encryption })
    try {
      const persisted = await restarted.connection(saved.id)
      expect(persisted.apiKey).toBe(input.apiKey)
      expect(persisted.credentialGeneration).toBe(old.credentialGeneration)
      await restarted.api.save({ ...input, id: saved.id, apiKey: 'rotated-fixture', keyStorage: 'device' })
      expect(persisted.signal.aborted).toBe(true)
      expect((await restarted.connection(saved.id)).credentialGeneration).not.toBe(persisted.credentialGeneration)
      await restarted.api.forgetKey(saved.id)
      expect((await restarted.api.list())[0].hasKey).toBe(false)
      expect(await readFile(filePath, 'utf8')).not.toContain('encryptedCredential')
      await restarted.api.remove(saved.id)
      expect((await restarted.api.list())[0]).toMatchObject({ archived: true, hasKey: false })
    } finally { restarted.dispose() }
  } finally { first.dispose(); await rm(root, { recursive: true, force: true }) }
})

test('unavailable secure storage fails closed instead of writing plaintext', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-model-'))
  const filePath = join(root, 'models.json')
  const service = createDesktopModelConnections({ filePath, encryption: {
    available: () => false,
    encrypt() { throw new Error('must not encrypt') },
    decrypt() { throw new Error('must not decrypt') }
  } })
  try {
    await expect(service.api.save({ ...input, keyStorage: 'device' })).rejects.toThrow('Secure key storage is unavailable')
    expect(await service.api.list()).toEqual([])
    expect((await service.api.save(input)).hasKey).toBe(true)
  } finally { service.dispose(); await rm(root, { recursive: true, force: true }) }
})
