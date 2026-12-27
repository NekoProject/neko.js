FROM alpine:latest AS builder
RUN apk add build-base cmake libffi-dev git --update-cache
WORKDIR /neko.js
COPY . .
RUN make distclean && make

FROM alpine:latest
RUN apk add libstdc++ libffi tini --no-cache
COPY --from=builder /neko.js/build/neko /bin/neko
COPY --from=builder /neko.js/examples /examples
COPY ./docker/entry.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod 755 /usr/local/bin/docker-entrypoint.sh
ENTRYPOINT ["tini", "--", "docker-entrypoint.sh"]
CMD ["run", "/examples/hello_world.js"]
