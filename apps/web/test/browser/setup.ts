import { startServer } from '../server.ts'

export default async function setup() {
  const server = await startServer(8941)
  return () => server.stop()
}
