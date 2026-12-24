#!/usr/bin/env node
'use strict'
/*
 * RakNet 10 <-> 11 传输网关（独立进程，默认关闭）。
 * 下游：模拟 RakNet 10 服务端；上游：作为 RakNet 11 客户端连 BDS。
 * 只转发游戏层字节，不改包体、不改协议号；协议翻译仍由 BDS 内 crossversion 插件负责。
 */
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')
const { Server, Client, EncapsulatedPacket, Reliability } = require('jsp-raknet')

const ROOT = __dirname
const cfg = JSON.parse(fs.readFileSync(process.env.GATEWAY_CONFIG || path.join(ROOT, 'config.json'), 'utf8'))
if (!cfg.gateway_enabled) { console.log('[raknet-gateway] gateway_enabled=false，退出'); process.exit(0) }

const logFile = path.join(ROOT, cfg.log_file || 'connections.log')
function log (obj) {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...obj })
  fs.appendFileSync(logFile, line + '\n')
  if (cfg.verbose) console.log('[raknet-gateway]', line)
}
const sessions = new Map()
const adv = { serverId: '', toString () { return `MCPE;CrossVersion RakNet Gateway;422;1.16.201;1;10;${cfg.listen_port};Gateway;Survival;1;${cfg.listen_port};${cfg.listen_port};` } }

function readVarint (buf, pos) {
  let v = 0, shift = 0
  for (let n = 0; pos + n < buf.length && n < 5; n++) {
    const b = buf[pos + n]
    v |= (b & 0x7f) << shift
    if (!(b & 0x80)) return { value: v, size: n + 1 }
    shift += 7
  }
  return null
}
function peekPacket (buf) {
  if (!buf || buf[0] !== 0xfe) return null
  try {
    const raw = zlib.inflateRawSync(buf.slice(1))
    const len = readVarint(raw, 0)
    if (!len) return null
    const id = raw[len.size]
    let protocol = null
    if (id === 1 && raw.length >= len.size + 5) protocol = raw.readInt32BE(len.size + 1)
    return { id, protocol, rawLen: raw.length }
  } catch (e) { return null }
}

function rawToPacket (buf) {
  const p = new EncapsulatedPacket()
  p.buffer = buf
  p.reliability = Reliability.ReliableOrdered
  p.orderChannel = 0
  return p
}
function sendTo (conn, buf, tag) {
  const c = conn.connection || conn
  try {
    if (tag) { const info = peekPacket(buf); log({ event: 'tx', tag, len: buf.length, id: info?.id ?? null, protocol: info?.protocol ?? null }) }
    c.addEncapsulatedToQueue(rawToPacket(buf), 0); c.sendQueue?.()
  } catch (e) { log({ event: 'send_error', tag, error: e.message }) }
}

const server = new Server('0.0.0.0', cfg.listen_port, adv)
server.listen().then(() => {
  console.log(`[raknet-gateway] listen ${cfg.listen_port} -> ${cfg.upstream_host}:${cfg.upstream_port}`)
  log({ event: 'start', listen: cfg.listen_port, upstream: `${cfg.upstream_host}:${cfg.upstream_port}` })
})

server.on('openConnection', (down) => {
  const started = Date.now()
  const s = { down, up: null, ready: false, pending: [], protocol: null }
  sessions.set(down.address.hash, s)
  log({ event: 'connect', address: down.address.hash, raknet: 10, protocol: null })
  down.on?.('close', (reason) => log({ event: 'disconnect', address: down.address.hash, raknet: 10, protocol: s.protocol, ms: Date.now() - started, reason: String(reason || '') }))

  const up = new Client(cfg.upstream_host, cfg.upstream_port)
  s.up = up
  up.on('connected', () => {
    s.ready = true
    log({ event: 'upstream_connected', address: down.address.hash, raknet: 10, protocol: s.protocol, handshake_ms: Date.now() - started })
    for (const buf of s.pending.splice(0)) sendTo(up, buf, 'pending_up')
  })
  up.on('encapsulated', (pkt) => {
    if (!pkt.buffer) return
    // 只读日志：不改包
    if (pkt.buffer.length > 0 && pkt.buffer[0] === 0xfe) {
      const info = peekPacket(pkt.buffer)
      if (info && info.id === 1 && info.protocol != null) s.protocol = info.protocol
    }
    const info = peekPacket(pkt.buffer)
    log({ event: 'rx', tag: 'from_bds', len: pkt.buffer.length, id: info?.id ?? null, protocol: info?.protocol ?? null })
    sendTo(down, pkt.buffer, 'down')
  })
  up.on('disconnect', (reason) => {
    s.ready = false
    log({ event: 'upstream_disconnect', address: down.address.hash, protocol: s.protocol, reason: String(reason || '') })
  })
  up.on('error', (e) => log({ event: 'upstream_error', address: down.address.hash, error: e?.message || String(e) }))
  up.connect()
})

server.on('encapsulated', (pkt, addr) => {
  const s = sessions.get(addr.hash)
  if (!s || !pkt.buffer) return
  if (pkt.buffer.length > 0 && pkt.buffer[0] === 0xfe) {
    const info = peekPacket(pkt.buffer)
    if (info && info.id === 1 && info.protocol != null) {
      s.protocol = info.protocol
      log({ event: 'login', address: addr.hash, raknet: 10, protocol: info.protocol })
    }
  }
  if (s.ready) sendTo(s.up, pkt.buffer, 'up')
  else { log({ event: 'queued_up', len: pkt.buffer.length }); s.pending.push(pkt.buffer) }
})

process.on('uncaughtException', (e) => log({ event: 'uncaught', error: e.stack || String(e) }))
process.on('unhandledRejection', (e) => log({ event: 'unhandled', error: String(e) }))
