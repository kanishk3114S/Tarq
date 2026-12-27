import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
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
  const sign = (command) => getSignedUrl(client, command, { expiresIn: URL_TTL_SECONDS });
  return {
    /** @param {string} key @param {{contentType: string, contentLength: number}} object */
    uploadUrl: (key, { contentType, contentLength }) =>
      sign(new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType, ContentLength: contentLength })),
    /** @param {string} key */
    downloadUrl: (key) => sign(new GetObjectCommand({ Bucket: bucket, Key: key })),
    /** @param {string} key */
    remove: (key) => client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })),
    ping: () => client.send(new HeadBucketCommand({ Bucket: bucket })),
    close: () => client.destroy(),
  };
}
