export const PORT = process.env.PORT || 3000
export const JWT_SECRET = process.env.JWT_SECRET || ''
export const NATS_SERVERS = process.env.NATS_SERVERS || 'nats://localhost:4222'
export const NATS_TOKEN = process.env.NATS_TOKEN || ''
export const LOG_VERBOSE = (process.env.LOG_VERBOSE ?? 'true').toLowerCase() !== 'false'
export const LOG_BODY_MAX_LEN = Number(process.env.LOG_BODY_MAX_LEN || 200)
