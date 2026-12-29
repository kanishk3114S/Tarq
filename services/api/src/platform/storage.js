import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const URL_TTL_SECONDS = 300;

/**
 * S3-compatible object storage. Only Node holds these credentials; everyone else gets short-lived URLs (PRD 34).
 * @param {{endpoint: string, region: string, bucket: string, accessKey: string, secretKey: string}} options
 */
export function createStorage({ endpoint, region, bucket, accessKey, secretKey }) {
  const client = new S3Client({
    endpoint,
    region,
    forcePathStyle: true,
    maxAttempts: 3,
    credentials: { accessKeyId: accessKey, secretAccessKey: secretKey },
    requestHandler: { requestTimeout: 10_000, connectionTimeout: 3000 },
  });
  const sign = (command, expiresIn = URL_TTL_SECONDS) => getSignedUrl(client, command, { expiresIn });
  return {
    /** The address takes exactly this type and length. @param {string} key @param {{contentType: string, contentLength?: number, seconds?: number}} object */
    uploadUrl: (key, { contentType, contentLength, seconds }) =>
      sign(
        new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType, ContentLength: contentLength }),
        seconds,
      ),
    /** What really arrived, or null. @param {string} key @returns {Promise<{size: number, type: string} | null>} */
    async head(key) {
      try {
        const { ContentLength, ContentType } = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { size: ContentLength ?? 0, type: ContentType ?? '' };
      } catch (error) {
        if (error?.$metadata?.httpStatusCode === 404) return null;
        throw error;
      }
    },
    /** @param {string} key */
    downloadUrl: (key) => sign(new GetObjectCommand({ Bucket: bucket, Key: key })),
    /** @param {string} key @param {Buffer} body @param {string} contentType */
    put: (key, body, contentType) =>
      client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType })),
    /** For small objects only. @param {string} key @returns {Promise<Buffer>} */
    get: async (key) => {
      const { Body } = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return Buffer.from(await Body.transformToByteArray());
    },
    /** Delete everything below a prefix. @param {string} prefix Must end with a slash. */
    async removeFolder(prefix) {
      if (!/[^/]\/$/.test(prefix)) throw new TypeError('A folder must end with a slash');
      for (;;) {
        const { Contents = [] } = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix }));
        if (!Contents.length) return;
        const Objects = Contents.map(({ Key }) => ({ Key }));
        const { Errors = [] } = await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects } }));
        if (Errors.length) throw new Error(`Storage kept ${Errors.length} objects`);
      }
    },
    /** @param {string} key */
    remove: (key) => client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })),
    ping: () => client.send(new HeadBucketCommand({ Bucket: bucket })),
    close: () => client.destroy(),
  };
}
