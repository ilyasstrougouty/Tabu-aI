// The FastAPI service keeps SQLite and training jobs on a persistent host.
const backend = new URL(process.env.API_ORIGIN || 'https://missing.invalid')
if (!process.env.API_ORIGIN || backend.protocol !== 'https:' ||
    backend.origin !== process.env.API_ORIGIN.trim().replace(/\/$/, '')) {
  throw new Error('Set API_ORIGIN to the HTTPS backend origin without /api')
}

export const config = {
  framework: 'vite',
  buildCommand: 'npm run build',
  outputDirectory: 'dist',
  rewrites: [{ source: '/api/:path*', destination: backend.origin + '/api/:path*' }],
}
