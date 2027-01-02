import { defaultDeps, handle } from '../server/http'
import { audit } from '../server/handlers'

export const maxDuration = 60
export const POST = handle((req) => audit(req, defaultDeps()))