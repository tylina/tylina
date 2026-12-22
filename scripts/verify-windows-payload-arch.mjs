// The Windows NSIS launcher itself may have a different Machine type.
// Check the installed application and the two actual native runtimes instead.
import assert from 'node:assert/strict'
import { open } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const expectedMachines = new Map([['x64', 0x8664], ['arm64', 0xaa64]])
const formatMachine = value => '0x' + value.toString(16).padStart(4, '0')

export async function readPeMachine(path) {
  const file = await open(path, 'r')
  try {
    const size = (await file.stat()).size
    const dos = Buffer.alloc(64)
    const dosRead = await file.read(dos, 0, dos.length, 0)
    assert.ok(dosRead.bytesRead === dos.length && dos.readUInt16LE(0) === 0x5a4d, 'Invalid DOS header')
    const peOffset = dos.readUInt32LE(0x3c)
    const header = Buffer.alloc(24)
    assert.ok(peOffset >= dos.length && peOffset <= size - header.length, 'Invalid PE header offset')
    const peRead = await file.read(header, 0, header.length, peOffset)
    assert.ok(peRead.bytesRead === header.length && header.readUInt32LE(0) === 0x4550, 'Invalid PE header')
    return header.readUInt16LE(4)
  } finally {
    await file.close()
  }
}

export async function verifyWindowsPayloadArch(installPath, arch) {
  const expected = expectedMachines.get(arch)
  assert.ok(expected, 'Expected x64 or arm64')
  for (const name of ['Tylina.exe', 'resources/runtime/tinymist.exe', 'resources/runtime/tylina-tinymist.exe']) {
    const actual = await readPeMachine(join(installPath, name))
    assert.equal(actual, expected, `${name}: expected ${formatMachine(expected)}, got ${formatMachine(actual)}`)
    console.log(`${name}: PE Machine ${formatMachine(actual)}`)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [arch, installPath] = process.argv.slice(2)
  assert.ok(installPath, 'Expected installed directory')
  await verifyWindowsPayloadArch(installPath, arch)
}
