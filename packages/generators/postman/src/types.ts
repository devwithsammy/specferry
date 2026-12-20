/** Minimal typings for the subset of Postman Collection v2.1 that Specferry emits. */

export interface PostmanKeyValue {
  key: string;
  value: string;
  type?: string;
  description?: string;
  disabled?: boolean;
}

export interface PostmanVariable {
  key: string;
  value: string;
  type: "string" | "boolean" | "any" | "number";
  description?: string;
}

export interface PostmanAuth {
  type: "noauth" | "bearer" | "basic" | "digest" | "apikey" | "oauth2";
  bearer?: PostmanKeyValue[];
  basic?: PostmanKeyValue[];
  digest?: PostmanKeyValue[];
  apikey?: PostmanKeyValue[];
  oauth2?: PostmanKeyValue[];
}

export interface PostmanUrl {
  raw: string;
  host: string[];
  path: string[];
  query?: PostmanKeyValue[];
  variable?: PostmanKeyValue[];
}

export interface PostmanBody {
  mode: "raw" | "urlencoded" | "formdata" | "file";
  raw?: string;
  urlencoded?: Array<PostmanKeyValue & { type: "text" }>;
  formdata?: Array<{ key: string; value?: string; src?: string[]; type: "text" | "file"; description?: string; disabled?: boolean }>;
  file?: { src: string | null };
  options?: { raw: { language: "json" | "xml" | "text" | "html" | "javascript" } };
}

export interface PostmanRequest {
  method: string;
  header: PostmanKeyValue[];
  url: PostmanUrl;
  body?: PostmanBody;
  auth?: PostmanAuth;
  description?: string;
}

export interface PostmanResponse {
  name: string;
  originalRequest: PostmanRequest;
  status: string;
  code: number;
  _postman_previewlanguage: string;
  header: PostmanKeyValue[];
  cookie: unknown[];
  body: string;
}

export interface PostmanRequestItem {
  name: string;
  request: PostmanRequest;
  response: PostmanResponse[];
}

export interface PostmanFolder {
  name: string;
  description?: string;
  item: PostmanItem[];
}

export type PostmanItem = PostmanRequestItem | PostmanFolder;

export interface PostmanCollection {
  info: {
    _postman_id: string;
    name: string;
    description?: string;
    schema: string;
    version?: string;
  };
  item: PostmanItem[];
  auth?: PostmanAuth;
  variable: PostmanVariable[];
}
