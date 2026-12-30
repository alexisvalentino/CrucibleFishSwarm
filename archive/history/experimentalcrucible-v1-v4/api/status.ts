import { defaultDeps, handle } from '../server/http'
import { status } from '../server/handlers'

export const GET = handle((req) => status(req, defaultDeps()))
