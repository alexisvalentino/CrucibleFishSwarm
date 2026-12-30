import { defaultDeps, handle } from '../server/http'
import { judge } from '../server/handlers'

export const maxDuration = 60
export const POST = handle((req) => judge(req, defaultDeps()))
