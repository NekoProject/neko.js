// How much the other side of a QUIC connection may send, on a stream or on all of them together: `first`
// bytes, and `more` each time it has used up all it has, or says that this holds it up (RFC 9000 §4).
// Throws if it sends more than it may.

export class Credit {
    #more;
    #used = 0;
    #wanted = false;

    constructor([ first, more ] = [ 1 << 24, 0 ]) {
        this.limit = first;
        this.#more = more;
    }

    // It has sent that many bytes more, or it is the final size of a stream that says so.
    use(bytes) {
        this.#used += bytes;

        if (this.#used > this.limit) {
            throw new Error(`${this.#used} bytes were sent, ${this.limit} were allowed`);
        }

        this.#wanted ||= this.#used === this.limit;
    }

    blocked() {
        this.#wanted = true;
    }

    // Returns whether there is a new limit to tell.
    raise() {
        const raised = this.#wanted && this.#more > 0;

        this.#wanted = false;
        this.limit += raised ? this.#more : 0;

        return raised;
    }
}
