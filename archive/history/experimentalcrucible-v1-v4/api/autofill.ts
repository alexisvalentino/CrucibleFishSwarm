import { defaultDeps, handle } from '../server/http'
import { autofill } from '../server/autofill'

export const maxDuration = 60
export const POST = handle((req) => autofill(req, defaultDeps()))
