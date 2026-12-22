import { ApiError } from "@/lib/api";

type DescriptorJSON = Omit<PublicKeyCredentialDescriptor, "id"> & { id: string };
export type CreationOptionsJSON = Omit<PublicKeyCredentialCreationOptions, "challenge" | "user" | "excludeCredentials"> & {
  challenge: string;
  user: Omit<PublicKeyCredentialUserEntity, "id"> & { id: string };
  excludeCredentials?: DescriptorJSON[];
};
export type RequestOptionsJSON = Omit<PublicKeyCredentialRequestOptions, "challenge" | "allowCredentials"> & { challenge: string; allowCredentials?: DescriptorJSON[] };

export function passkeysSupported() {
  return typeof window !== "undefined" && window.isSecureContext && typeof window.PublicKeyCredential !== "undefined" && !!navigator.credentials;
}
function decode(value: string): ArrayBuffer {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), c => c.charCodeAt(0)).buffer;
}
function encode(value: ArrayBuffer) {
  return btoa(Array.from(new Uint8Array(value), c => String.fromCharCode(c)).join("")).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
function descriptor(value: DescriptorJSON): PublicKeyCredentialDescriptor { return { ...value, id: decode(value.id) }; }

function serialize(credential: PublicKeyCredential) {
  const common = { id: credential.id, rawId: encode(credential.rawId), type: credential.type, authenticatorAttachment: credential.authenticatorAttachment, clientExtensionResults: credential.getClientExtensionResults() };
  const response = credential.response;
  if ("attestationObject" in response) {
    const registration = response as AuthenticatorAttestationResponse;
    return { ...common, response: { attestationObject: encode(registration.attestationObject), clientDataJSON: encode(registration.clientDataJSON), transports: registration.getTransports?.() ?? [] } };
  }
  const assertion = response as AuthenticatorAssertionResponse;
  return { ...common, response: { authenticatorData: encode(assertion.authenticatorData), clientDataJSON: encode(assertion.clientDataJSON), signature: encode(assertion.signature), userHandle: assertion.userHandle ? encode(assertion.userHandle) : null } };
}

export async function createPasskey(options: CreationOptionsJSON) {
  const credential = await navigator.credentials.create({ publicKey: { ...options, challenge: decode(options.challenge), user: { ...options.user, id: decode(options.user.id) }, excludeCredentials: options.excludeCredentials?.map(descriptor) } }) as PublicKeyCredential | null;
  if (!credential) throw new ApiError(0, "passkey_cancelled");
  return serialize(credential);
}
export async function getPasskey(options: RequestOptionsJSON) {
  const credential = await navigator.credentials.get({ publicKey: { ...options, challenge: decode(options.challenge), allowCredentials: options.allowCredentials?.map(descriptor) } }) as PublicKeyCredential | null;
  if (!credential) throw new ApiError(0, "passkey_cancelled");
  return serialize(credential);
}
export function passkeyError(error: unknown) {
  if (error instanceof ApiError) return error;
  if (error instanceof DOMException && error.name === "NotAllowedError") return new ApiError(0, "passkey_cancelled");
  if (error instanceof DOMException && error.name === "InvalidStateError") return new ApiError(0, "passkey_exists");
  return new ApiError(0, "passkey_unavailable");
}
