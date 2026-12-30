import { defaultDeps, handle } from '../server/http'
import { evidence } from '../server/handlers'

export const maxDuration = 60
export const POST = handle((req) => evidence(req, defaultDeps()))
