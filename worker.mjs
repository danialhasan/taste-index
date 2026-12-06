export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const referer = request.headers.get('referer') || ''
    const country = request.cf?.country || ''
    const city = request.cf?.city || ''
    const colo = request.cf?.colo || ''

    if (url.pathname === '/_ping') {
      const event = (url.searchParams.get('e') || 'event').replace(/[^a-z0-9_-]/gi, '').slice(0, 32)
      const slug = (url.searchParams.get('s') || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 64)
      console.log(JSON.stringify({ event, slug, referer, country, city, colo }))
      return new Response(null, {
        status: 204,
        headers: { 'cache-control': 'no-store' },
      })
    }

    const isIframe = request.headers.get('sec-fetch-dest') === 'iframe'
    const isAsset = /\.(js|css|png|jpg|jpeg|webp|svg|ico|woff2?|map|txt|json)$/i.test(url.pathname)
    if (request.method === 'GET' && !isAsset && !isIframe) {
      console.log(
        JSON.stringify({
          event: 'pageview',
          path: url.pathname,
          referer,
          country,
          city,
          colo,
          ua: (request.headers.get('user-agent') || '').slice(0, 120),
        })
      )
    }

    return env.ASSETS.fetch(request)
  },
}
