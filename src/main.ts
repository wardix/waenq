import { Hono, type Context } from 'hono'
import { getConnInfo } from 'hono/bun'
import { logger } from 'hono/logger'
import { jwt } from 'hono/jwt'
import { connect, headers, JSONCodec } from 'nats'
import {
  JWT_SECRET,
  LOG_BODY_MAX_LEN,
  LOG_VERBOSE,
  NATS_SERVERS,
  NATS_TOKEN,
  PORT,
} from './config'

const app = new Hono()
const jc = JSONCodec()

app.use(logger())

function getClientIp(c: Context): string {
  const cfIp = c.req.header('cf-connecting-ip')?.trim()
  if (cfIp) return cfIp

  const realIp = c.req.header('x-real-ip')?.trim()
  if (realIp) return realIp

  const forwardedFor = c.req.header('x-forwarded-for')
  if (forwardedFor) {
    const firstIp = forwardedFor.split(',')[0]?.trim()
    if (firstIp) return firstIp
  }

  try {
    return getConnInfo(c).remote.address || 'unknown'
  } catch {
    return 'unknown'
  }
}

function formatJid(to: unknown): string {
  const raw = `${to}`
  if (
    raw.endsWith('@g.us') ||
    raw.endsWith('@s.whatsapp.net') ||
    raw.endsWith('@lid')
  ) {
    return raw
  }
  return `${raw}@s.whatsapp.net`
}

function formatLogText(value: unknown, maxLen: number): string {
  if (value === undefined || value === null) return ''
  const raw = typeof value === 'string' ? value : JSON.stringify(value)
  const normalized = raw.replace(/\s+/g, ' ').trim()
  if (maxLen > 0 && normalized.length > maxLen) {
    return `${normalized.slice(0, maxLen)}...`
  }
  return normalized
}

app.get('/', (c) => c.json({ message: 'OK' }))

app.post('/v2/messages', jwt({ secret: JWT_SECRET, alg: 'HS256' }), async (c) => {
  const data = await c.req.json()
  const ip = getClientIp(c)
  const jid = formatJid(data.to)
  const jwtPayload = c.get('jwtPayload') as { sub?: string } | undefined

  const nc = await connect({
    servers: NATS_SERVERS,
    token: NATS_TOKEN,
  })

  try {
    const js = nc.jetstream()
    const messageHeaders = headers()

    messageHeaders.set('to', btoa(jid))
    messageHeaders.set('body', btoa(data.body))
    for (const key in data) {
      if (!['body', 'to', 'text', 'image', 'video', 'document'].includes(key)) {
        messageHeaders.set(key, btoa(data[key]))
      }
    }

    const payload =
      data.body === 'text'
        ? jc.encode(data.text)
        : new Uint8Array(Buffer.from(data[data.body], 'base64'))

    await js.publish('jobs.wa_delivery', payload, { headers: messageHeaders })

    if (LOG_VERBOSE) {
      const contentKey = data.body === 'text' ? 'message' : 'caption'
      const rawContent = data.body === 'text' ? data.text : data.caption
      console.log(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          ip,
          sub: jwtPayload?.sub,
          to: jid,
          type: data.body,
          [contentKey]: formatLogText(rawContent, LOG_BODY_MAX_LEN),
          status: 'ok',
        }),
      )
    }

    return c.json({ message: 'ok' })
  } catch (err) {
    if (LOG_VERBOSE) {
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          ip,
          sub: jwtPayload?.sub,
          to: jid,
          type: data.body,
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        }),
      )
    }
    throw err
  } finally {
    await nc.drain()
  }
})

export default {
  port: Number(PORT),
  fetch: app.fetch,
}
