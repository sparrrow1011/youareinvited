#!/bin/bash
# Creates the private S3 bucket for database backups, and a key that can only add
# files to it. Run once in AWS CloudShell; see docs/BACKUPS.md.
set -euo pipefail
export AWS_PAGER=""
REGION=${REGION:-eu-west-1}  # Ireland: not the same city as the server
KEY_NAME=bidden-backup-uploader
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
BUCKET="bidden-db-backups-$ACCOUNT"

if ! aws s3api head-bucket --bucket "$BUCKET" >/dev/null 2>&1; then
  aws s3api create-bucket --bucket "$BUCKET" --region "$REGION" \
    --create-bucket-configuration "LocationConstraint=$REGION" >/dev/null
fi
aws s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
# S3 deletes at the next midnight after 13 days, so within 14, like on the server.
aws s3api put-bucket-lifecycle-configuration --bucket "$BUCKET" --lifecycle-configuration \
  '{"Rules":[{"ID":"delete-old-backups","Status":"Enabled","Filter":{},"Expiration":{"Days":13}}]}' >/dev/null

aws iam get-user --user-name "$KEY_NAME" >/dev/null 2>&1 || aws iam create-user --user-name "$KEY_NAME" >/dev/null
if [ -n "$(aws iam list-access-keys --user-name "$KEY_NAME" --query 'AccessKeyMetadata[].AccessKeyId' --output text)" ]; then
  echo "$KEY_NAME already has a key. If you lost it, delete it in IAM and run this again." >&2
  exit 1
fi
# The user has no other rights: it can add new files here, and nothing else. It
# can't read, replace or delete a backup.
POLICY='{"Version":"2012-10-17","Statement":[{"Sid":"AddNewBackupsOnly","Effect":"Allow",
  "Principal":{"AWS":"arn:aws:iam::'$ACCOUNT':user/'$KEY_NAME'"},
  "Action":"s3:PutObject","Resource":"arn:aws:s3:::'$BUCKET'/*",
  "Condition":{"Null":{"s3:if-none-match":"false"}}}]}'
for try in 1 2 3 4 5 6; do  # a new user takes a few seconds to be known to S3
  aws s3api put-bucket-policy --bucket "$BUCKET" --policy "$POLICY" 2>/dev/null && break
  [ "$try" = 6 ] && { echo "Could not set the bucket policy. Run this again." >&2; exit 1; }
  sleep 5
done

read -r ID SECRET < <(aws iam create-access-key --user-name "$KEY_NAME" \
  --query 'AccessKey.[AccessKeyId,SecretAccessKey]' --output text)
cat <<END

Done. Enter these on the server, and don't share them:

  Bucket:      $BUCKET
  Region:      $REGION
  Access key:  $ID
  Secret key:  $SECRET
END
