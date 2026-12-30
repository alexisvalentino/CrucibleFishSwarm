import { defaultDeps, handle } from '../server/http'
import { aiAssist } from '../server/handlers'

export const maxDuration = 60
export const POST = handle((req) => aiAssist(req, defaultDeps()))
