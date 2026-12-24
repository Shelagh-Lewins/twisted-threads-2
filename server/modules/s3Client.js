import { S3Client } from '@aws-sdk/client-s3';

export const S3_REGION =
  process.env.AWSRegion ||
  process.env.AWS_REGION ||
  process.env.AWS_DEFAULT_REGION ||
  'us-east-1';

const s3Client = new S3Client({ region: S3_REGION });

export default s3Client;
