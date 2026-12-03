# PLANNER Helm Chart

This Helm Chart simplifies the deployment of [PLANNER](https://github.com/topchiyev/planner) on Kubernetes.

Shoutout to [this issue](https://github.com/plankanban/planka/issues/192) for requesting a Helm Chart!

## Issues

By using the Bitnami chart for PostgreSQL, there is an issue where once deployed, if trying to use a different password then it will be ignored as the Persistant Volume (PV) will already exist with the previous password. See warning from Bitnami below:

> **Warning!** Setting a password will be ignored on new installation in the case when previous Posgresql release was deleted through the helm command. In that case, old PVC will have an old password, and setting it through helm won't take effect. Deleting persistent volumes (PVs) will solve the issue. Refer to [issue 2061](https://github.com/bitnami/charts/issues/2061) for more details

If you want to fully uninstall this chart including the data, follow [these steps](https://github.com/bitnami/charts/blob/main/bitnami/postgresql/README.md#uninstalling-the-chart) from the Bitnami Chart's docs.

## Usage

Build and use this chart from a checkout. Point `image.repository` and `image.tag` at a published Planner image from this project, or one you built and pushed to your own registry. Run the commands below from `charts/planner` unless noted otherwise.

## Build and install the chart

Generate a unique secret and choose administrator credentials for your instance; the values below are examples:

```bash
git clone https://github.com/topchiyev/planner.git
cd planner/charts/planner
helm dependency build
export SECRETKEY=$(openssl rand -hex 64)
helm install planner . --set secretkey=$SECRETKEY  \
--set admin_email="demo@demo.demo"  \
--set admin_password="demo"  \
--set admin_name="Demo Demo" \
--set admin_username="demo"
```

To access PLANNER you can port forward using the following command:

```bash
kubectl port-forward $POD_NAME 3000:1337
```

### Accessing Externally

To access PLANNER externally you can use the following configuration

```bash
# HTTP only
helm install planner . --set secretkey=$SECRETKEY \
--set admin_email="demo@demo.demo"  \
--set admin_password="demo"  \
--set admin_name="Demo Demo" \
--set admin_username="demo" \
--set ingress.enabled=true \
--set ingress.hosts[0].host=planner.example.dev \

# HTTPS
helm install planner . --set secretkey=$SECRETKEY \
--set admin_email="demo@demo.demo"  \
--set admin_password="demo"  \
--set admin_name="Demo Demo" \
--set admin_username="demo" \
--set ingress.enabled=true \
--set ingress.hosts[0].host=planner.example.dev \
--set ingress.tls[0].secretName=planner-tls \
--set ingress.tls[0].hosts[0]=planner.example.dev \
```

or create a values.yaml file like:

````yaml
secretkey: "<InsertSecretKey>"
# The admin section needs to be present for new instances of PLANNER, after the first start you can remove the lines starting with admin_. If you want the admin user to be unchangeable admin_email: has to stay
# After changing the config you have to run ```helm upgrade planner . -f values.yaml```

# Admin user
admin_email: "demo@demo.demo" # Do not remove if you want to prevent this user from being edited/deleted
admin_password: "demo"
admin_name: "Demo Demo"
admin_username: "demo"
# Admin user

# Ingress
ingress:
  enabled: true
  hosts:
    - host: planner.example.dev
      paths:
        - path: /
          pathType: ImplementationSpecific

  # Needed for HTTPS
  tls:
    - secretName: planner-tls # existing TLS secret in k8s
      hosts:
        - planner.example.dev
```

```bash
helm install planner . -f values.yaml
```

### Things to consider if production hosting

If you want to host PLANNER for more than just playing around with, you might want to do the following things:

- Create a `values.yaml` with your config, as this will make applying upgrades much easier in the future.
- Create your `secretkey` once and store it either in a secure vault, or in your `values.yaml` file so it will be the same for upgrading in the future.
- Specify a password for `postgresql.auth.password` as there have been issues with the postgresql chart generating new passwords locking you out of the data you've already stored. (see [this issue](https://github.com/bitnami/charts/issues/2061))

Any questions or concerns, [raise an issue](https://github.com/topchiyev/planner/issues/new).

## Advanced Configuration

### Base URL

PLANNER has to be told the address the browser actually uses, because it only accepts websocket connections from that origin. Getting it wrong is what produces a page that loads blank and never finishes connecting.

The chart works it out for you:

- With ingress enabled, it uses the first ingress host, over `https` when `ingress.tls` is set and `http` when it is not.
- With ingress disabled, it uses `defaultBaseUrl`, which is `http://localhost:3000` to match the port-forward above. If you port forward to a different port, or reach the service by another address, set it to match:

  ```yaml
  defaultBaseUrl: "http://planner.internal:8080"
  ```

- `baseUrl` overrides both, for the cases the chart cannot work out on its own, such as a proxy in front of the ingress that terminates TLS elsewhere:

  ```yaml
  baseUrl: "https://planner.example.dev"
  ```

### Probes

Both probes hit `/` on the container port and otherwise leave Kubernetes' defaults alone. If PLANNER is on slow storage, or waits on a database that is still starting, the first start can outlast the probe and the pod restarts in a loop that looks like PLANNER crashing. Give it more room rather than turning the probes off:

```yaml
livenessProbe:
  enabled: true
  path: /
  initialDelaySeconds: 60
  failureThreshold: 10

readinessProbe:
  enabled: true
  path: /
  initialDelaySeconds: 15
```

`periodSeconds`, `timeoutSeconds` and `successThreshold` are available too, and any field left unset keeps the Kubernetes default.

### Extra Volume Mounts

The Helm chart supports mounting arbitrary ConfigMaps, Secrets, and Volumes to the PLANNER deployment using the `extraMounts` configuration. This is especially useful for scenarios like:

- Adding custom configuration files
- Mounting TLS certificates from existing secrets
- Adding temporary or persistent storage volumes

**Note**: ConfigMaps and Secrets must be created separately before referencing them in `extraMounts`.

#### Basic Usage

Use the `extraMounts` section to mount any type of volume:

```yaml
extraMounts:
  # Mount CA certificate from existing ConfigMap
  - name: ca-certs
    mountPath: /etc/ssl/certs/custom-ca.crt
    subPath: ca.crt
    readOnly: true
    configMap:
      name: ca-certificates # Must exist

  # Mount TLS certificates from existing Secret
  - name: tls-certs
    mountPath: /etc/ssl/private
    readOnly: true
    secret:
      secretName: planner-tls-secret # Must exist
      items:
        - key: tls.crt
          path: server.crt
        - key: tls.key
          path: server.key

  # Temporary storage
  - name: temp-storage
    mountPath: /tmp/planner-temp
    readOnly: false
    emptyDir:
      sizeLimit: 1Gi

  # Host path mount
  - name: backup-storage
    mountPath: /var/lib/planner-backups
    readOnly: false
    hostPath:
      path: /var/lib/planner-backups
      type: DirectoryOrCreate

  # NFS mount
  - name: nfs-storage
    mountPath: /shared/data
    readOnly: false
    nfs:
      server: nfs.example.com
      path: /exports/planner
```

### Environment Variables from Secrets

You can reference values from existing secrets in environment variables:

```yaml
extraEnv:
  - name: SMTP_PASSWORD
    valueFrom:
      secretName: smtp-credentials
      key: password
  - name: CUSTOM_API_KEY
    valueFrom:
      secretName: api-credentials
      key: api-key
```

### Custom Terms of Service

You can provide your own End User Terms of Service by passing the markdown files directly via `values.yaml` in the `terms` configuration block. This automates the creation of a corresponding ConfigMap and volume mount.

```yaml
terms:
  enabled: true
  customFiles:
    en-US.md: |
      # End User Terms of Service
      ...
      [confirmations]::
      ---
      ✔️ **I have read and accept these End User Terms of Service**
    de-DE.md: |
      # Nutzungsbedingungen
      ...
      [confirmations]::
      ---
      ✔️ **Ich habe diese Nutzungsbedingungen gelesen und akzeptiere sie**
```

### Image Digest Pinning

For enhanced security and reproducibility, you can pin the container image using its SHA256 digest instead of relying solely on tags. This ensures you always deploy the exact same image, preventing tag mutations or accidental updates.

#### Finding the Image Digest

You can find the digest of a specific image tag using:

```bash
docker inspect ghcr.io/topchiyev/planner:latest --format='{{index .RepoDigests 0}}'
# Output: ghcr.io/topchiyev/planner@sha256:abc123def456...

# Or with skopeo
skopeo inspect docker://ghcr.io/topchiyev/planner:latest
```

#### Usage

You can use digest pinning in several ways:

**Option 1: Digest with tag (recommended)**

Includes the tag for reference while using the digest for verification:

```bash
helm install planner . --set secretkey=$SECRETKEY \
  --set image.tag=latest \
  --set image.digest=abc123def456... \
  --set admin_email="demo@demo.demo" \
  --set admin_password="demo" \
  --set admin_name="Demo Demo" \
  --set admin_username="demo"
```

Or in values.yaml:

```yaml
image:
  repository: ghcr.io/topchiyev/planner
  tag: latest
  digest: "abc123def456ab89cd12ef34ab56cd78ef90ab12cd34ef56ab78cd90ef12ab34"
```

**Option 2: Digest only**

If you prefer to pin only by digest without specifying a tag:

```yaml
image:
  repository: ghcr.io/topchiyev/planner
  tag: "" # Empty - digest alone identifies the image
  digest: "abc123def456ab89cd12ef34ab56cd78ef90ab12cd34ef56ab78cd90ef12ab34"
```

#### Security Benefits

- **Immutability**: Ensures you always deploy the exact same image
- **Supply Chain Security**: Protects against tag mutations or registry compromise
- **Reproducibility**: Makes deployments fully reproducible across environments
- **Audit Trail**: Provides clear image identity in deployment manifests

````
