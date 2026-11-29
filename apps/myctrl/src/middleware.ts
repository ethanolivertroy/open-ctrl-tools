import { defineMiddleware } from 'astro:middleware';
import { getControlMarkdownRewritePath, prefersMarkdown } from './lib/content-negotiation';

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.request.method !== 'GET') {
    return next();
  }

  const url = new URL(context.request.url);
  const mdPath = getControlMarkdownRewritePath(url.pathname);
  if (!mdPath) {
    return next();
  }

  const accept = context.request.headers.get('accept');
  if (prefersMarkdown(accept)) {
    const response = await context.rewrite(mdPath);
    const headers = new Headers(response.headers);
    headers.set('Vary', 'Accept');
    headers.set(
      'Link',
      `<https://myctrl.tools${url.pathname.replace(/\/+$/, '')}>; rel="canonical"`,
    );
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  const response = await next();
  if (response.status >= 200 && response.status < 300) {
    const headers = new Headers(response.headers);
    headers.set('Vary', 'Accept');
    headers.set('Link', `<${mdPath}>; rel="alternate"; type="text/markdown"`);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  return response;
});
