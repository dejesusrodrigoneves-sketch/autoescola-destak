export const publicRoutes = {
  home: "/",
  privacy: "/privacidade",
  terms: "/termos",
} as const;

export const prerenderedRoutes = [
  publicRoutes.home,
  publicRoutes.privacy,
  publicRoutes.terms,
] as const;
