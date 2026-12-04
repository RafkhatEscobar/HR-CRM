export function GET() {
  return Response.json({ app: 'voronkahr', hhHandoff: 1 }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
