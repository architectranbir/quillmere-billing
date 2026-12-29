// The name and the logo belong to the deployment, not to the code. Set them in web/.env.local or in the build.
const env = import.meta.env as Record<string, string | undefined>;
export const brand = { name: env.VITE_BRAND_NAME ?? 'Quillmere', logo: env.VITE_BRAND_LOGO };
