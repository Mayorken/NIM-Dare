declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    MEDIA: R2Bucket;
    MODERATION_ADMIN_TOKEN?: string;
    MODERATION_SALT?: string;
  }
}
