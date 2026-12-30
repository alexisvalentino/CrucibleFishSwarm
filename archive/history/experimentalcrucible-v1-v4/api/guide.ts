import { defaultDeps, handle } from '../server/http'
import { guide } from '../server/handlers'

export const maxDuration = 30
export const POST = handle((req) => guide(req, defaultDeps()))
