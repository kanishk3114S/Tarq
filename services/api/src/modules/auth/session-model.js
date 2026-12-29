import { Schema } from 'mongoose';

/** One sign-in on one device. Refreshing changes its token and never adds a second document (AUTH-11, AUTH-12). */
const schema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, required: true },
    family_id: { type: String, required: true },
    token_hash: { type: String, required: true },
    previous_token_hash: { type: String, default: null },
    rotated_at: { type: Date, default: null },
    /** When a password or code last proved who this is (AUTH-15). */
    authenticated_at: { type: Date, required: true },
    /** When a code last opened the admin area for this sign-in (PRD 26). */
    stepped_up_at: { type: Date, default: null },
    device: { type: String, required: true, maxlength: 80 },
    ip_prefix: { type: String, default: null },
    /** Two letters from our own CDN, or null. Nobody else is ever asked where an address is. */
    country: { type: String, default: null, match: /^[A-Z]{2}$/ },
    last_used_at: { type: Date, required: true },
    expires_at: { type: Date, required: true },
    ends_at: { type: Date, required: true },
    revoked_at: { type: Date, default: null },
    revoke_reason: {
      type: String,
      enum: [
        'signed_out',
        'signed_out_everywhere',
        'replaced',
        'reused',
        'password_changed',
        'deleting',
        'suspended',
        null,
      ],
      default: null,
    },
  },
  {
    collection: 'refresh_sessions',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  },
);
schema.index({ token_hash: 1 }, { unique: true, name: 'token' });
schema.index({ family_id: 1 }, { unique: true, name: 'family' });
schema.index({ user_id: 1, revoked_at: 1, last_used_at: -1 }, { name: 'by_user' });
schema.index({ expires_at: 1 }, { expireAfterSeconds: 0, name: 'expiry' });

/** @param {import('mongoose').Connection} connection */
export const sessionModel = (connection) => connection.model('RefreshSession', schema);
