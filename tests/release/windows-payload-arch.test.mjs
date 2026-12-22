import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { readPeMachine, verifyWindowsPayloadArch } from '../../scripts/verify-windows-payload-arch.mjs'

function header(machine) {
  const bytes = Buffer.alloc(128)
  bytes.writeUInt16LE(0x5a4d, 0)
  bytes.writeUInt32LE(80, 0x3c)
  bytes.writeUInt32LE(0x4550, 80)
  bytes.writeUInt16LE(machine, 84)
  return bytes
}
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'tylina-pe-fixture-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}
test('reads known PE Machine values; does not infer native architecture from a filename', async t => {
  const root = await fixture(t)
  const path = join(root, 'fixture.exe')
  for (const machine of [0x8664, 0xaa64, 0x014c, 0xa641]) {
    await writeFile(path, header(machine))
    assert.equal(await readPeMachine(path), machine)
  }
})
test('rejects malformed DOS, PE signatures and out-of-bounds offsets', async t => {
  const root = await fixture(t)
  const path = join(root, 'fixture.exe')
  const invalidOffset = header(0xaa64)
  invalidOffset.writeUInt32LE(0xffffffff, 0x3c)
  const invalidSignature = header(0x8664)
  invalidSignature.writeUInt32LE(0, 80)
  for (const bytes of [Buffer.alloc(4), Buffer.alloc(128), invalidOffset, invalidSignature, header(0xaa64).subarray(0, 100)]) {
    await writeFile(path, bytes)
    await assert.rejects(readPeMachine(path), /Invalid (?:DOS|PE) header/)
  }
})
test('checks all installed runtime binaries independently of the outer launcher', async t => {
  const root = await fixture(t)
  await mkdir(join(root, 'resources/runtime'), { recursive: true })
  const names = ['Tylina.exe', 'resources/runtime/tinymist.exe', 'resources/runtime/tylina-tinymist.exe']
  for (const [arch, machine] of [['x64', 0x8664], ['arm64', 0xaa64]]) {
    for (const name of names) await writeFile(join(root, name), header(machine))
    await verifyWindowsPayloadArch(root, arch)
  }
  await writeFile(join(root, names[2]), header(0x8664))
  await assert.rejects(verifyWindowsPayloadArch(root, 'arm64'), /tylina-tinymist\.exe: expected 0xaa64, got 0x8664/)
  await assert.rejects(verifyWindowsPayloadArch(root, 'x64'), /Tylina\.exe: expected 0x8664, got 0xaa64/)
})
