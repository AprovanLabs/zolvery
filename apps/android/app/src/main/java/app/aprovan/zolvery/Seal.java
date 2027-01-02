package app.aprovan.zolvery;

import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONException;
import org.json.JSONObject;

/** The keys notifications are encrypted for, and the reading of them (RFC 8291, aes128gcm). */
final class Seal {
    private static final int B64 = Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP;
    /** The DER that precedes an uncompressed P-256 point in an X.509 public key. */
    private static final byte[] X509 = {
        0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, (byte) 0x86, 0x48, (byte) 0xce, 0x3d, 0x02, 0x01,
        0x06, 0x08, 0x2a, (byte) 0x86, 0x48, (byte) 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00,
    };
    private static final int HEAD = 21, POINT = 65, TAG = 16;

    private Seal() {}

    static String text(byte[] b) {
        return Base64.encodeToString(b, B64);
    }

    static byte[] bytes(String s) {
        return Base64.decode(s, B64);
    }

    static byte[] random(int n) {
        byte[] b = new byte[n];
        new SecureRandom().nextBytes(b);
        return b;
    }

    /** New keys, as kept on this device. */
    static JSONObject make() throws GeneralSecurityException, JSONException {
        KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
        g.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair pair = g.generateKeyPair();
        ECPoint w = ((ECPublicKey) pair.getPublic()).getW();
        byte[] point = new byte[POINT];
        point[0] = 4;
        fill(w.getAffineX(), point, 1);
        fill(w.getAffineY(), point, 33);
        return new JSONObject()
                .put("secret", text(pair.getPrivate().getEncoded()))
                .put("p256dh", text(point))
                .put("auth", text(random(16)));
    }

    /** The part the server gets. */
    static JSONObject shared(JSONObject keys) throws JSONException {
        return new JSONObject().put("p256dh", keys.getString("p256dh")).put("auth", keys.getString("auth"));
    }

    private static void fill(BigInteger n, byte[] out, int at) {
        byte[] b = n.toByteArray();
        int len = Math.min(32, b.length);
        System.arraycopy(b, b.length - len, out, at + 32 - len, len);
    }

    /** What `sealed` says. Throws when it wasn't sealed for these keys. */
    static String open(JSONObject keys, String sealed) throws GeneralSecurityException, JSONException {
        byte[] raw;
        try {
            raw = bytes(sealed);
        } catch (IllegalArgumentException e) {
            throw new GeneralSecurityException("Not base64");
        }
        int start = HEAD + POINT;
        if (raw.length < start + TAG + 1 || raw[20] != POINT || raw[HEAD] != 4)
            throw new GeneralSecurityException("Not a sealed message");
        byte[] salt = slice(raw, 0, 16);
        byte[] theirs = slice(raw, HEAD, POINT);
        byte[] mine = bytes(keys.getString("p256dh"));
        byte[] auth = bytes(keys.getString("auth"));

        KeyFactory f = KeyFactory.getInstance("EC");
        PrivateKey secret = f.generatePrivate(new PKCS8EncodedKeySpec(bytes(keys.getString("secret"))));
        ECPublicKey other = (ECPublicKey) f.generatePublic(new X509EncodedKeySpec(join(X509, theirs)));
        KeyAgreement agree = KeyAgreement.getInstance("ECDH");
        agree.init(secret);
        agree.doPhase(other, true);

        byte[] ikm = expand(hmac(auth, agree.generateSecret()),
                join(ascii("WebPush: info\0"), mine, theirs), 32);
        byte[] prk = hmac(salt, ikm);
        byte[] key = expand(prk, ascii("Content-Encoding: aes128gcm\0"), 16);
        byte[] nonce = expand(prk, ascii("Content-Encoding: nonce\0"), 12);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(TAG * 8, nonce));
        byte[] plain = c.doFinal(raw, start, raw.length - start);
        int end = plain.length - 1;
        while (end >= 0 && plain[end] == 0) end--;
        if (end < 0 || plain[end] != 2) throw new GeneralSecurityException("Not one record");
        return new String(plain, 0, end, StandardCharsets.UTF_8);
    }

    private static byte[] hmac(byte[] key, byte[] data) throws GeneralSecurityException {
        Mac m = Mac.getInstance("HmacSHA256");
        m.init(new SecretKeySpec(key, "HmacSHA256"));
        return m.doFinal(data);
    }

    /** HKDF's expansion, for at most one block. */
    private static byte[] expand(byte[] prk, byte[] info, int n) throws GeneralSecurityException {
        return slice(hmac(prk, join(info, new byte[] {1})), 0, n);
    }

    private static byte[] ascii(String s) {
        return s.getBytes(StandardCharsets.US_ASCII);
    }

    private static byte[] slice(byte[] b, int at, int n) {
        byte[] out = new byte[n];
        System.arraycopy(b, at, out, 0, n);
        return out;
    }

    private static byte[] join(byte[]... parts) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (byte[] p : parts) out.write(p, 0, p.length);
        return out.toByteArray();
    }
}
