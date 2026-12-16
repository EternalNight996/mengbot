#!/bin/sh
# Renew the Baidu API proxy certificate, signed by the local private CA.
# 证书里的 IP 不在仓库里：跑之前 export DEPLOY_HOST=<origin-ip>（实际地址见私有运维手册）。
set -eu
DIR=/opt/mengbot/api-proxy/certs
cd "$DIR"
if [ ! -f ca.pem ] || [ ! -f ca-key.pem ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -keyout ca-key.pem -out ca.pem \
    -subj "/CN=MengBot Internal CA" >/dev/null 2>&1
  chmod 600 ca-key.pem
  chmod 644 ca.pem
fi
if [ -f cert.pem ] && openssl x509 -checkend 2592000 -noout -in cert.pem >/dev/null 2>&1; then
  echo "certificate still valid"
  exit 0
fi
openssl req -newkey rsa:2048 -nodes -keyout key.pem -out server.csr \
  -subj "/CN=${DEPLOY_HOST:?set DEPLOY_HOST}" >/dev/null 2>&1
printf "subjectAltName=IP:${DEPLOY_HOST:?set DEPLOY_HOST}\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n" > server.ext
openssl x509 -req -in server.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -out cert.pem -days 825 -extfile server.ext >/dev/null 2>&1
chmod 600 key.pem
chmod 644 cert.pem
rm -f server.csr server.ext ca.srl
docker restart mengbot-api-proxy >/dev/null
echo "certificate renewed"
