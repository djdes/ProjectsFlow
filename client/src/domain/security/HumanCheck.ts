// A confirmation the server asks for when a session looks like a program.
export type HumanCheck = {
  readonly channel: 'email' | 'telegram';
  // Where the code was sent, masked.
  readonly hint: string;
};
