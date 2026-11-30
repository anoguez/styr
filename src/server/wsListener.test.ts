import { generateKeyPairSync } from 'node:crypto'
import { createConnection, type Socket } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import type { AccessStore } from '@host/remoteAccess/accessStore.js'
import { createSecureClientHandshake } from '@host/remoteAccess/secureClient.js'
import { CLOSE, limitKey, type NetworkListener } from './wsListener.js'
import { listenOnLoopback, networkHost, TestPhone, type Credentials } from './networkFixture.js'

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms))

/** A protocol-2 hello from a device that has nothing else to say. */
const secureHello = (): string =>
  createSecureClientHandshake({
    pinnedFingerprint: '0'.repeat(64),
    identity: { privateKey: generateKeyPairSync('ed25519').privateKey, publicKey: '' },
    signIn: { type: 'auth', deviceId: 'x' },
    maxMessageBytes: 1024
  }).start()

describe('network listener', () => {
  let host: ReturnType<typeof networkHost>
  let store: AccessStore
  let listener: NetworkListener
  const phones: TestPhone[] = []

  async function start(): Promise<void> {
    store = host.store()
    listener = await listenOnLoopback(host, store)
  }

  const phone = (headers?: Record<string, string>): TestPhone => {
    const created = new TestPhone(listener.address.port, store.identity().fingerprint, { headers })
    phones.push(created)
    return created
  }

  /** Pairs a new device through the QR's secret. */
  async function pairDevice(name = 'iPhone'): Promise<Credentials> {
    const offer = store.startPairing()
    const device = phone()
    await device.opened()
    const credentials = await device.pair(offer.secret, name)
    device.close()
    return credentials!
  }

  beforeEach(async () => {
    host = networkHost()
    await start()
  })

  afterEach(async () => {
    for (const p of phones.splice(0)) p.close()
    await listener.close()
    host.cleanup()
  })

  it('pairs once with the QR secret and then signs in with the device token alone', async () => {
    const credentials = await pairDevice()
    expect(store.devices()).toHaveLength(1)
    expect(store.devices()[0]).not.toHaveProperty('verifier')

    const again = phone()
    await again.opened()
    await expect(again.authenticate(credentials)).resolves.toBe(true)
  })

  it('keeps working across a restart of the listener and the store, with no new QR', async () => {
    const credentials = await pairDevice()
    await listener.close()
    await start()
    for (let attempt = 0; attempt < 3; attempt++) {
      const device = phone()
      await device.opened()
      await expect(device.authenticate(credentials)).resolves.toBe(true)
      device.close()
    }
  })

  it('never puts the private key or the pairing secret on the wire', async () => {
    const offer = store.startPairing()
    const sent: string[] = []
    const record = (device: TestPhone): void => {
      const original = device.socket.send.bind(device.socket) as (data: string) => void
      device.socket.send = ((data: string) => {
        sent.push(String(data))
        original(data)
      }) as never
    }
    const device = phone()
    await device.opened()
    record(device)
    const credentials = await device.pair(offer.secret, 'Pixel')
    device.close()
    const again = phone()
    await again.opened()
    record(again)
    await expect(again.authenticate(credentials!)).resolves.toBe(true)
    expect(sent.length).toBeGreaterThan(2)
    for (const text of sent) {
      expect(text).not.toContain(credentials!.privateKey)
      expect(text).not.toContain(offer.secret)
    }
  })

  it('refuses a pairing secret twice, after it expires, and a wrong one', async () => {
    const offer = store.startPairing()
    const first = phone()
    await first.opened()
    await expect(first.pair(offer.secret, 'one')).resolves.toBeDefined()

    const second = phone()
    await second.opened()
    await expect(second.pair(offer.secret, 'two')).resolves.toBeUndefined()
    expect((await second.waitClosed()).code).toBe(CLOSE.UNAUTHORIZED)

    const expiring = store.startPairing()
    host.state.clock += 2 * 60 * 1000 + 1
    const late = phone()
    await late.opened()
    await expect(late.pair(expiring.secret, 'late')).resolves.toBeUndefined()

    store.startPairing()
    const wrong = phone()
    await wrong.opened()
    await expect(wrong.pair('f'.repeat(40), 'guess')).resolves.toBeUndefined()
    expect(store.devices()).toHaveLength(1)
    // The failed guess spent the open offer too.
    expect(store.pairing()).toBeUndefined()
  })

  it('refuses a wrong token, an unknown device and a revoked device before any hub traffic', async () => {
    const credentials = await pairDevice()
    await tick()
    const before = host.hub.clientCount()

    const wrongToken = phone()
    await wrongToken.opened()
    await expect(
      wrongToken.authenticate({
        ...credentials,
        privateKey: generateKeyPairSync('ed25519')
          .privateKey.export({ type: 'pkcs8', format: 'der' })
          .toString('base64')
      })
    ).resolves.toBe(false)
    expect((await wrongToken.waitClosed()).code).toBe(CLOSE.UNAUTHORIZED)

    const unknown = phone()
    await unknown.opened()
    await expect(unknown.authenticate({ ...credentials, deviceId: 'nope' })).resolves.toBe(false)

    store.revoke(credentials.deviceId)
    const revoked = phone()
    await revoked.opened()
    await expect(revoked.authenticate(credentials)).resolves.toBe(false)
    expect(host.hub.clientCount()).toBe(before)
  })

  it('does not send the server hello to a peer that has not signed in', async () => {
    const device = phone()
    await device.opened()
    device.send(secureHello())
    // The host's Noise message 2: ciphertext, not JSON, and no hub client yet.
    const reply = await device.next()
    expect(() => JSON.parse(reply)).toThrow()
    expect(host.hub.clientCount()).toBe(0)
  })

  it('refuses a protocol-1 hello with 4401 and no answer', async () => {
    const device = phone()
    await device.opened()
    device.send({ type: 'hello', clientNonce: 'a'.repeat(32) })
    expect((await device.waitClosed()).code).toBe(CLOSE.UNAUTHORIZED)
    expect(device.messages).toEqual([])
  })

  it('gives a sniffer nothing to sign in with: a captured sign-in or pairing cannot be replayed', async () => {
    const offer = store.startPairing()
    /** Each connection's third handshake message: the device's proof, bound to that session. */
    const proofs: string[] = []
    const watch = (device: TestPhone): void => {
      const original = device.socket.send.bind(device.socket) as (data: string) => void
      let count = 0
      device.socket.send = ((data: string) => {
        if (++count === 2) proofs.push(String(data))
        original(data)
      }) as never
    }
    const pairing = phone()
    await pairing.opened()
    watch(pairing)
    const credentials = (await pairing.pair(offer.secret, 'victim'))!
    const signing = phone()
    await signing.opened()
    watch(signing)
    await signing.authenticate(credentials)
    expect(proofs).toHaveLength(2)

    // Replayed on a new connection, after a fresh hello, it fails: the keys and hash differ.
    for (const captured of proofs) {
      const attacker = phone()
      await attacker.opened()
      attacker.send(secureHello())
      await attacker.next()
      attacker.send(captured)
      expect((await attacker.waitClosed()).code).toBe(CLOSE.UNAUTHORIZED)
    }
    expect(store.devices()).toHaveLength(1)
  })

  it('refuses a token from a different install (another key pair)', async () => {
    const credentials = await pairDevice()
    // The phone pins the fingerprint it was given; another install has another key.
    const impostor = new TestPhone(listener.address.port, '0'.repeat(64))
    phones.push(impostor)
    await impostor.opened()
    await expect(impostor.authenticate(credentials)).resolves.toBe(false)
  })

  it('stops listening to a revoked device at once, even if it ignores the close', async () => {
    const credentials = await pairDevice()
    const device = phone()
    await device.opened()
    await device.authenticate(credentials)
    device.rpc()
    expect(host.hub.clientCount()).toBe(1)
    store.revoke(credentials.deviceId)
    // Immediately, before any close handshake could finish: the hub no longer has the client.
    expect(host.hub.clientCount()).toBe(0)
  })

  it('tells a device that the terminal it was attached to ended', async () => {
    const credentials = await pairDevice()
    const device = phone()
    await device.opened()
    await device.authenticate(credentials)
    const { peer, pushed } = device.rpc()
    await peer.request('terminal:attach', ['t-open'])
    // The host has already forgotten the session when its exit is announced.
    host.state.sessions.delete('t-open')
    host.hub.broadcast('terminal:exit', { id: 't-open', exitCode: 0 })
    await tick()
    expect(pushed.filter(([method]) => method === 'terminal:exit')).toHaveLength(1)
  })

  it('ends a revoked device’s live connection', async () => {
    const credentials = await pairDevice()
    const device = phone()
    await device.opened()
    await device.authenticate(credentials)
    device.rpc()
    expect(listener.connections()).toBe(1)
    store.revoke(credentials.deviceId)
    const closed = await device.waitClosed()
    expect(closed.code).toBe(CLOSE.REVOKED)
    await tick()
    expect(listener.connections()).toBe(0)
    expect(host.hub.clientCount()).toBe(0)
  })

  it('answers the hub once signed in, filtered by the shared workspaces', async () => {
    const credentials = await pairDevice()
    const device = phone()
    await device.opened()
    await device.authenticate(credentials)
    const { peer, pushed } = device.rpc()
    await tick()
    expect(pushed[0]?.[0]).toBe('server:hello')
    const list = (await peer.request('workspaces:list', [])) as { workspaces: { id: string }[] }
    expect(list.workspaces.map((w) => w.id)).toEqual(['open'])
  })

  it('refuses a frame over the handshake limit before sign-in', async () => {
    const device = phone()
    await device.opened()
    device.send('x'.repeat(5000))
    expect((await device.waitClosed()).code).toBe(1009)
    expect(host.hub.clientCount()).toBe(0)
  })

  it('refuses a frame over the session limit after sign-in', async () => {
    const credentials = await pairDevice()
    const device = phone()
    await device.opened()
    await device.authenticate(credentials)
    device.rpc()
    device.socket.send(
      '{"jsonrpc":"2.0","method":"x","params":["' + 'a'.repeat(9 * 1024 * 1024) + '"]}'
    )
    expect((await device.waitClosed()).code).toBe(1009)
  })

  it('closes on binary frames, bad JSON and the wrong first message, and rate limits repeats', async () => {
    for (const bad of [Buffer.from([1, 2, 3]), 'not json', '{"type":"auth"}', '[]', '{}']) {
      const device = phone()
      await device.opened()
      device.socket.send(bad)
      const closed = await device.waitClosed()
      expect([CLOSE.UNAUTHORIZED, CLOSE.BAD_REQUEST]).toContain(closed.code)
    }
    // Five failures from this address: the next connection is turned away.
    const blocked = phone()
    await expect(blocked.opened()).rejects.toThrow('429')
    expect(host.state.log.some((line) => line.includes('too many failed attempts'))).toBe(true)
    expect(host.hub.clientCount()).toBe(0)
  })

  it('drops a peer that never finishes the handshake', async () => {
    await listener.close()
    store = host.store()
    const { startNetworkListener } = await import('./wsListener.js')
    const { createNetworkPolicy } = await import('@host/remoteAccess/gate.js')
    listener = await startNetworkListener(
      {
        hub: host.hub,
        store,
        policy: () =>
          createNetworkPolicy({
            isOpen: () => true,
            activeId: () => 'open',
            sessionWorkspace: () => ({ exists: false }),
            currentGlobal: () => ({}),
            sourcesOf: () => []
          }),
        log: () => {},
        handshakeMs: 50,
        host: '127.0.0.1'
      },
      0
    )
    const device = phone()
    await device.opened()
    expect((await device.waitClosed()).code).toBe(CLOSE.TIMEOUT)
  })

  /** A listener whose admission rule the test decides, on loopback. */
  async function listenWith(admit: (local: string, remote: string) => string | undefined) {
    await listener.close()
    store = host.store()
    const { startNetworkListener } = await import('./wsListener.js')
    listener = await startNetworkListener(
      {
        hub: host.hub,
        store,
        policy: host.policy,
        log: (message) => host.state.log.push(message),
        host: '127.0.0.1',
        admit
      },
      0
    )
  }

  it("drops a socket from outside this computer's networks before reading a byte", async () => {
    const seen: [string, string][] = []
    await listenWith((local, remote) => {
      seen.push([local, remote])
      return 'not on this network'
    })
    // A pairing offer is open: from outside the network it cannot even be tried.
    const offer = store.startPairing()
    const device = phone()
    await expect(device.opened()).rejects.toThrow()
    // A raw socket gets no answer at all, not even an HTTP status.
    const raw: Socket = createConnection({ host: '127.0.0.1', port: listener.address.port })
    let answered = ''
    raw.on('data', (chunk) => (answered += chunk.toString()))
    raw.on('error', () => undefined)
    raw.write('GET / HTTP/1.1\r\nHost: x\r\n\r\n')
    await new Promise((resolve) => raw.once('close', resolve))
    expect(answered).toBe('')
    expect(seen[0]).toEqual(['127.0.0.1', '127.0.0.1'])
    expect(host.state.log.some((line) => line.includes('not on this network'))).toBe(true)
    expect(host.hub.clientCount()).toBe(0)
    // The pairing offer was not spent: nothing reached the handshake.
    expect(store.pairing()?.secret).toBe(offer.secret)
  })

  it('checks again at the upgrade, in case this computer left the network meanwhile', async () => {
    let calls = 0
    // Admitted when the socket opens, refused when it asks to upgrade.
    await listenWith(() => (++calls > 1 ? 'left the network' : undefined))
    const device = phone()
    await expect(device.opened()).rejects.toThrow()
    expect(calls).toBe(2)
    expect(host.state.log.some((line) => line.includes('left the network'))).toBe(true)
    expect(host.hub.clientCount()).toBe(0)
  })

  describe('pairing by approval', () => {
    /** The host's screen: the questions it got, and an answer to give. */
    function screen() {
      const asked: { name: string; code: string; source: string; answer(allow: boolean): void }[] =
        []
      let withdrawn = 0
      let busy = false
      const port = {
        ask(
          question: { name: string; code: string; source: string },
          answer: (allow: boolean) => void
        ) {
          if (busy) return undefined
          asked.push({ ...question, answer })
          return { withdraw: () => void withdrawn++ }
        }
      }
      return {
        port,
        asked,
        withdrawn: () => withdrawn,
        setBusy: (value: boolean) => (busy = value)
      }
    }

    async function listenAsking(ui: ReturnType<typeof screen>, approvalMs?: number) {
      await listener.close()
      store = host.store()
      listener = await listenOnLoopback(host, store, { approvals: ui.port, approvalMs })
    }

    it('waits for the answer, with both screens on the same code, then pairs', async () => {
      const ui = screen()
      await listenAsking(ui)
      store.startPairing()
      const device = phone()
      await device.opened()
      const pending = device.request('Pixel 9')
      await vi.waitFor(() => expect(ui.asked).toHaveLength(1))
      expect(ui.asked[0]).toMatchObject({ name: 'Pixel 9', source: '127.0.0.1' })
      expect(ui.asked[0]!.code).toBe(device.approvalCode)
      // Nothing reaches the hub while the question waits.
      expect(host.hub.clientCount()).toBe(0)
      ui.asked[0]!.answer(true)
      const credentials = await pending
      expect(credentials).toBeDefined()
      expect(store.devices().map((entry) => entry.id)).toEqual([credentials!.deviceId])
      await vi.waitFor(() => expect(host.hub.clientCount()).toBe(1))

      // It signs in with its own key from then on.
      const again = phone()
      await again.opened()
      await expect(again.authenticate(credentials!)).resolves.toBe(true)
    })

    it('is let go, with nothing added, when turned down', async () => {
      const ui = screen()
      await listenAsking(ui)
      store.startPairing()
      const device = phone()
      await device.opened()
      const pending = device.request('Pixel 9')
      await vi.waitFor(() => expect(ui.asked).toHaveLength(1))
      ui.asked[0]!.answer(false)
      await expect(pending).resolves.toBeUndefined()
      expect((await device.waitClosed()).code).toBe(CLOSE.UNAUTHORIZED)
      expect(store.devices()).toEqual([])
    })

    it('is refused at once while no Add device window is open, asking nobody', async () => {
      const ui = screen()
      await listenAsking(ui)
      const device = phone()
      await device.opened()
      await expect(device.request('Pixel 9')).resolves.toBeUndefined()
      expect(ui.asked).toEqual([])
    })

    it('turns a second device away as busy while one question waits', async () => {
      const ui = screen()
      await listenAsking(ui)
      store.startPairing()
      ui.setBusy(true)
      const device = phone()
      await device.opened()
      await expect(device.request('Pixel 9')).resolves.toBeUndefined()
      expect((await device.waitClosed()).code).toBe(CLOSE.BUSY)
    })

    it('withdraws the question when the device leaves or is not answered in time', async () => {
      const ui = screen()
      await listenAsking(ui, 80)
      store.startPairing()
      const leaving = phone()
      await leaving.opened()
      void leaving.request('Pixel 9')
      await vi.waitFor(() => expect(ui.asked).toHaveLength(1))
      leaving.close()
      await vi.waitFor(() => expect(ui.withdrawn()).toBe(1))
      // It saw this window's code: the window closes, so no other code can be tried in it.
      expect(store.pairing()).toBeUndefined()
      expect(host.state.log.some((line) => line.includes('began pairing and stopped'))).toBe(true)

      store.startPairing()
      const slow = phone()
      await slow.opened()
      void slow.request('iPad')
      await vi.waitFor(() => expect(ui.asked).toHaveLength(2))
      expect((await slow.waitClosed()).code).toBe(CLOSE.TIMEOUT)
      expect(ui.withdrawn()).toBe(2)
      // An answer after that changes nothing.
      ui.asked[1]!.answer(true)
      expect(store.devices()).toEqual([])
    })

    it('closes the window when a device that saw the host value leaves before the question', async () => {
      // A relay works out the host's code from its value and hangs up when it does not match:
      // without this, it could look at code after code with nothing shown.
      const ui = screen()
      await listenAsking(ui)
      store.startPairing()
      const peeker = phone()
      await peeker.opened()
      void peeker.request('Pixel 9', { revealAfter: false })
      await vi.waitFor(() => expect(peeker.sawHostValue).toBe(true))
      expect(ui.asked).toEqual([])
      peeker.close()
      await vi.waitFor(() => expect(store.pairing()).toBeUndefined())
      // A second look needs a new code, made by the person at this computer.
      const again = phone()
      await again.opened()
      await expect(again.request('Pixel 9')).resolves.toBeUndefined()
      expect(ui.asked).toEqual([])
    })

    it('keeps the window open for a device that was allowed', async () => {
      const ui = screen()
      await listenAsking(ui)
      store.startPairing()
      const device = phone()
      await device.opened()
      const pending = device.request('Pixel 9')
      await vi.waitFor(() => expect(ui.asked).toHaveLength(1))
      ui.asked[0]!.answer(true)
      await expect(pending).resolves.toBeDefined()
      device.close()
      await tick(30)
      expect(host.state.log.some((line) => line.includes('began pairing and stopped'))).toBe(false)
    })

    it('gives one look per window, even to requests made side by side', async () => {
      const ui = screen()
      await listenAsking(ui)
      store.startPairing()
      const first = phone()
      const second = phone()
      await Promise.all([first.opened(), second.opened()])
      void first.request('Pixel 9', { revealAfter: false })
      await vi.waitFor(() => expect(first.sawHostValue).toBe(true))
      // The first holds the window: the second is refused before it learns anything.
      await expect(second.request('iPad')).resolves.toBeUndefined()
      expect(second.sawHostValue).toBe(false)
      expect((await second.waitClosed()).code).toBe(CLOSE.UNAUTHORIZED)
      first.close()
      await vi.waitFor(() => expect(store.pairing()).toBeUndefined())
    })

    it('a stale request cannot close a window opened since', async () => {
      const ui = screen()
      await listenAsking(ui)
      store.startPairing()
      const peeker = phone()
      await peeker.opened()
      void peeker.request('Pixel 9', { revealAfter: false })
      await vi.waitFor(() => expect(peeker.sawHostValue).toBe(true))
      // The person closes Add device and opens it again while the peek is still connected.
      store.cancelPairing()
      const fresh = store.startPairing()
      peeker.close()
      await tick(50)
      expect(store.pairing()).toBe(fresh)
    })

    it('a host that takes no requests (styr serve) refuses them', async () => {
      store.startPairing()
      const device = phone()
      await device.opened()
      await expect(device.request('Pixel 9')).resolves.toBeUndefined()
      expect((await device.waitClosed()).code).toBe(CLOSE.UNAUTHORIZED)
      expect(store.devices()).toEqual([])
    })
  })

  describe('a peer that holds slots', () => {
    /** A socket that upgrades and then says nothing. */
    function idle(): Promise<{ ws: WebSocket; status: number | 'open' }> {
      return new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${listener.address.port}/`)
        ws.on('open', () => resolve({ ws, status: 'open' }))
        ws.on('unexpected-response', (_request, response) =>
          resolve({ ws, status: response.statusCode ?? 0 })
        )
        ws.on('error', () => undefined)
      })
    }

    it('may not hold more than its share of the handshake slots', async () => {
      // Loopback gets a larger share than a network address (every ssh-tunnelled device is
      // 127.0.0.1), still half the global 16, so another address always has room.
      const held = await Promise.all(Array.from({ length: 8 }, () => idle()))
      const statuses = held.map((entry) => entry.status)
      expect(statuses.filter((status) => status === 'open')).toHaveLength(8)
      const more = await idle()
      expect(more.status).toBe(429)
      for (const entry of [...held, more]) entry.ws.terminate()
    })

    it('is turned away after hanging up before signing in, again and again', async () => {
      // Opening, saying nothing and closing just before the timeout used to cost nothing.
      for (let round = 0; round < 5; round++) {
        const entry = await idle()
        expect(entry.status).toBe('open')
        entry.ws.close()
        await tick(30)
      }
      const after = await idle()
      expect(after.status).toBe(429)
      expect(host.state.log.some((line) => line.includes('too many failed attempts'))).toBe(true)
      after.ws.terminate()
    })
  })

  it('counts IPv6 addresses by their /64, so one machine cannot slip the limits', () => {
    expect(limitKey('192.168.1.20')).toBe('192.168.1.20')
    expect(limitKey('fd12:3456:0:1:aaaa::1')).toBe(limitKey('fd12:3456:0:1:bbbb::2'))
    expect(limitKey('fd12:3456:0:1::1')).toBe('fd12:3456:0:1::/64')
    expect(limitKey('fd12:3456:0:2::1')).not.toBe(limitKey('fd12:3456:0:1::1'))
    expect(limitKey('fe80::1')).toBe('fe80:0:0:0::/64')
  })

  it('refuses proxy headers, browser origins and unknown paths', async () => {
    const proxied = phone({ 'X-Forwarded-For': '8.8.8.8' })
    await expect(proxied.opened()).rejects.toThrow('400')
    const browser = phone({ Origin: 'https://evil.example' })
    await expect(browser.opened()).rejects.toThrow('403')
    const other = new WebSocket(`ws://127.0.0.1:${listener.address.port}/admin`)
    await new Promise<void>((resolve) => {
      other.on('error', () => resolve())
      other.on('unexpected-response', (_r, response) => {
        expect(response.statusCode).toBe(404)
        resolve()
      })
    })
  })

  it('answers a plain HTTP request with nothing useful', async () => {
    const response = await fetch(`http://127.0.0.1:${listener.address.port}/`)
    expect(response.status).toBe(426)
    expect(await response.text()).toBe('')
  })

  it('survives garbage on the raw socket', async () => {
    await new Promise<void>((resolve) => {
      const socket = createConnection(listener.address.port, '127.0.0.1', () => {
        socket.write(Buffer.from([0xff, 0xfe, 0x00, 0x10]))
        socket.write('GET / HTTP/1.1\r\n\r\n')
      })
      socket.on('close', () => resolve())
      socket.on('error', () => resolve())
      setTimeout(() => socket.destroy(), 100)
    })
    const credentials = await pairDevice()
    const device = phone()
    await device.opened()
    await expect(device.authenticate(credentials)).resolves.toBe(true)
  })

  it('drops idle sockets past the per-address cap, and takes new ones once they close', async () => {
    const open = (): Promise<{ socket: Socket; closed: Promise<void> }> =>
      new Promise((resolve) => {
        const socket = createConnection(listener.address.port, '127.0.0.1', () =>
          resolve({ socket, closed })
        )
        const closed = new Promise<void>((done) => socket.once('close', () => done()))
        socket.on('error', () => undefined)
      })
    // Loopback's cap is twice the listener's 32 connections.
    const held = await Promise.all(Array.from({ length: 64 }, open))
    const extra = await open()
    await expect(extra.closed).resolves.toBeUndefined()
    for (const { socket } of held) socket.destroy()
    await Promise.all(held.map(({ closed }) => closed))
    await tick()
    const credentials = await pairDevice()
    const device = phone()
    await device.opened()
    await expect(device.authenticate(credentials)).resolves.toBe(true)
  })

  it('reports connection counts for the keep-awake hold', async () => {
    const counts: number[] = []
    await listener.close()
    store = host.store()
    const { startNetworkListener } = await import('./wsListener.js')
    listener = await startNetworkListener(
      {
        hub: host.hub,
        store,
        policy: host.policy,
        log: () => {},
        onConnections: (count) => counts.push(count),
        host: '127.0.0.1'
      },
      0
    )
    const credentials = await pairDevice()
    const device = phone()
    await device.opened()
    await device.authenticate(credentials)
    device.close()
    await tick(50)
    expect(counts).toEqual([1, 0, 1, 0])
  })

  describe('what the hub shows a signed-in device', () => {
    async function signedIn() {
      const credentials = await pairDevice()
      const device = phone()
      await device.opened()
      await device.authenticate(credentials)
      const rpc = device.rpc()
      await tick()
      rpc.pushed.length = 0
      return rpc
    }

    it('delivers board broadcasts only while the active workspace is shared', async () => {
      const { pushed } = await signedIn()
      host.hub.broadcast('tasks:changed')
      await tick()
      expect(pushed.map(([method]) => method)).toEqual(['tasks:changed'])
      pushed.length = 0
      host.state.shared.clear()
      for (const channel of [
        'tasks:changed',
        'agents:changed',
        'server:notify',
        'review:changed'
      ]) {
        host.hub.broadcast(channel, { title: 'secret' })
      }
      await tick()
      expect(pushed).toEqual([])
    })

    it('never leaks another workspace on any broadcast', async () => {
      const { pushed } = await signedIn()
      host.state.active = 'closed'
      host.hub.broadcast('server:tray', {
        statuses: [{ taskId: 'TASK-2', workspaceId: 'closed' }],
        titles: { 'closed:TASK-2': 'Secret' }
      })
      host.hub.broadcast('workspaces:activity', { activeId: 'closed', byWorkspace: { closed: {} } })
      host.hub.broadcast('workspaces:changed', {
        activeId: 'closed',
        workspaces: [{ id: 'closed', name: 'Secret' }]
      })
      host.hub.broadcast('terminal:runtimeState', { id: 't-closed' })
      host.hub.broadcast('terminal:exit', { id: 't-closed', exitCode: 0 })
      host.hub.broadcast('settings:changed', { shell: 'secret' })
      host.hub.broadcast('tasks:changed')
      await tick()
      expect(JSON.stringify(pushed)).not.toMatch(/Secret|secret|closed/)
    })

    it('streams terminal data only for attached, shared terminals', async () => {
      const { peer, pushed } = await signedIn()
      await peer.request('terminal:attach', ['t-open', 80, 24])
      await expect(peer.request('terminal:attach', ['t-closed', 80, 24])).rejects.toThrow(
        /not in a workspace shared/
      )
      host.hub.terminalData('t-open', { data: 'hello', sequence: 2, marks: [] })
      host.hub.terminalData('t-closed', { data: 'secret', sequence: 2, marks: [] })
      await tick()
      expect(pushed.map(([method, params]) => [method, (params[0] as { id: string }).id])).toEqual([
        ['terminal:data', 't-open']
      ])
    })

    it('detaches terminals when their workspace is unshared, and refuses the next call', async () => {
      const { peer, pushed } = await signedIn()
      await peer.request('terminal:attach', ['t-open'])
      host.state.shared.clear()
      host.hub.refresh()
      host.hub.terminalData('t-open', { data: 'after', sequence: 3, marks: [] })
      await tick()
      expect(pushed.filter(([method]) => method === 'terminal:data')).toEqual([])
      await expect(peer.request('tasks:list', [])).rejects.toThrow(/not shared/)
      expect(host.state.calls).not.toContain('kill t-open')
    })

    it('refuses desktop-only channels and other workspaces, and keeps app-level settings', async () => {
      const { peer } = await signedIn()
      await expect(peer.request('remote:connect', [])).rejects.toThrow(/Not available/)
      await expect(
        peer.request('server:experimental', [{ externalSources: true }])
      ).rejects.toThrow()
      await expect(peer.request('workspaces:create', ['x'])).rejects.toThrow()
      await expect(peer.request('workspaces:switch', ['closed'])).rejects.toThrow(/not shared/)
      await expect(
        peer.request('settings:save', [{ workspaceId: 'closed', workspace: {}, global: {} }])
      ).rejects.toThrow(/not shared/)
      // App-level settings are saved as the desktop has them, whatever the device sent.
      await peer.request('settings:save', [
        { workspaceId: 'open', workspace: { storageDir: '/etc' }, global: { storageDir: '/etc' } }
      ])
      expect(host.state.calls.filter((call) => call.startsWith('save'))).toEqual([
        `save ${JSON.stringify({ workspaceId: 'open', workspace: {}, global: host.state.global })}`
      ])
      expect(host.state.calls).not.toContain('experimental')
    })

    it('hides the other workspaces’ terminals and tray rows in answers', async () => {
      const { peer } = await signedIn()
      expect(
        ((await peer.request('terminal:list', [])) as { id: string }[]).map((s) => s.id)
      ).toEqual(['t-open'])
      expect(JSON.stringify(await peer.request('server:tray', []))).not.toContain('Secret')
    })

    it('ignores writes to a terminal that is not shared', async () => {
      const { peer } = await signedIn()
      peer.notify('terminal:write', ['t-closed', 'rm -rf'])
      peer.notify('terminal:write', ['t-open', 'ls'])
      await tick()
      expect(host.state.calls).toEqual(['write t-open ls'])
    })
  })
})
