import type { APIRoute, GetStaticPaths } from 'astro';
import { packageResponse } from '../../../../lib/api';
import { getPackage, packages } from '../../../../lib/catalog';

export const getStaticPaths: GetStaticPaths = () => packages.map((pkg) => ({ params: { slug: pkg.slug } }));

export const GET: APIRoute = ({ params }) => Response.json(packageResponse(getPackage(params.slug!)!));
