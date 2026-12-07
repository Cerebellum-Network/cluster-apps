/**
 * The Payment Service (ddc-node cluster/payment-service), called straight from
 * the console with the cluster manager's wallet delegation token: its
 * `/v1/admin/*` routes check that the token's account is the cluster's manager,
 * so each change is the manager's own, signed, and the console backend stays
 * read-only.
 */

/** An error answer from the Payment Service, in its `{error: {code, message}}` envelope. */
export class PaymentError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentError';
  }
}

type Fetch = typeof fetch;

export class PaymentApi {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly fetchImpl: Fetch = (...args) => fetch(...args),
  ) {}

  get<T>(path: string, signal?: AbortSignal): Promise<T> {
    return this.call<T>('GET', path, { signal });
  }

  post<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<T> {
    return this.call<T>('POST', path, { body, headers });
  }

  patch<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<T> {
    return this.call<T>('PATCH', path, { body, headers });
  }

  put<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<T> {
    return this.call<T>('PUT', path, { body, headers });
  }

  delete<T>(path: string, headers?: Record<string, string>): Promise<T> {
    return this.call<T>('DELETE', path, { headers });
  }

  private async call<T>(
    method: string,
    path: string,
    o: { body?: unknown; headers?: Record<string, string>; signal?: AbortSignal },
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${this.token}` };
    if (o.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers: { ...headers, ...o.headers },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      signal: o.signal,
    });
    let parsed: { error?: { code?: string; message?: string } } = {};
    try {
      parsed = ((await res.json()) as typeof parsed | null) ?? {};
    } catch {
      // Not JSON: the status says enough.
    }
    if (!res.ok) {
      throw new PaymentError(
        res.status,
        parsed.error?.code ?? `http_${res.status}`,
        parsed.error?.message ?? `HTTP ${res.status}`,
      );
    }
    return parsed as T;
  }
}
