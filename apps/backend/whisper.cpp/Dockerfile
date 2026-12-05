# Dockerfile for whisper.cpp ASR service
# Builds whisper.cpp with OPUS support and runs the HTTP server

FROM ubuntu:22.04 AS builder

# Install build dependencies
RUN apt-get update && apt-get install -y \
    build-essential \
    cmake \
    git \
    libopus-dev \
    libssl-dev \
    pkg-config \
    wget \
    && rm -rf /var/lib/apt/lists/*

# Clone whisper.cpp
WORKDIR /opt
RUN git clone --depth 1 --branch v1.5.4 https://github.com/ggerganov/whisper.cpp.git

# Build whisper.cpp
WORKDIR /opt/whisper.cpp
RUN mkdir build && cd build && \
    cmake .. \
        -DWHISPER_BUILD_SERVER=ON \
        -DWHISPER_OPUS=ON \
        -DWHISPER_BUILD_CLI=ON \
        -DWHISPER_BUILD_SHARED=ON \
        -DCMAKE_BUILD_TYPE=Release \
    && cmake --build . --config Release --parallel $(nproc)

# Runtime stage
FROM ubuntu:22.04 AS runtime

# Install runtime dependencies
RUN apt-get update && apt-get install -y \
    libopus0 \
    libssl3 \
    libgomp1 \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Copy built binaries
COPY --from=builder /opt/whisper.cpp/build/bin/main /usr/local/bin/whisper-cli
COPY --from=builder /opt/whisper.cpp/build/bin/server /usr/local/bin/whisper-server
COPY --from=builder /opt/whisper.cpp/build/libwhisper.so* /usr/local/lib/

# Create model directory
RUN mkdir -p /models

# Download base English model (approx 142MB)
RUN cd /models && \
    curl -L -o ggml-base.en.bin \
    https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin

# Also download tiny model for faster testing (approx 75MB)
RUN cd /models && \
    curl -L -o ggml-tiny.en.bin \
    https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin

# Create non-root user
RUN useradd -m -s /bin/bash whisper
USER whisper
WORKDIR /home/whisper

# Expose server port
EXPOSE 9000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
    CMD curl -f http://localhost:9000/health || exit 1

# Run server
ENTRYPOINT ["whisper-server"]
CMD ["--host", "0.0.0.0", "--port", "9000", "--model", "/models/ggml-base.en.bin"]