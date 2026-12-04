# whisper.cpp build configuration for Local Live Tutor
# This is a minimal CMakeLists.txt for building whisper.cpp with required features

cmake_minimum_required(VERSION 3.16)
project(whisper LANGUAGES C CXX)

set(CMAKE_C_STANDARD 11)
set(CMAKE_CXX_STANDARD 17)

# Platform-specific settings
if(WIN32)
    add_compile_definitions(_CRT_SECURE_NO_WARNINGS)
    set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} /MP")
else()
    set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -pthread -fPIC")
endif()

# Build options
option(WHISPER_BUILD_TESTS "Build tests" OFF)
option(WHISPER_BUILD_EXAMPLES "Build examples" OFF)
option(WHISPER_BUILD_SERVER "Build server" ON)
option(WHISPER_BUILD_SHARED "Build shared library" ON)
option(WHISPER_BUILD_STATIC "Build static library" ON)
option(WHISPER_BUILD_CLI "Build CLI" ON)
option(WHISPER_CUBLAS "Enable CUDA BLAS" OFF)
option(WHISPER_METAL "Enable Metal (macOS)" OFF)
option(WHISPER_ACCELERATE "Enable Accelerate (macOS)" OFF)
option(WHISPER_COREML "Enable CoreML (macOS)" OFF)
option(WHISPER_OPUS "Enable OPUS support" ON)
option(WHISPER_SDL2 "Enable SDL2 for examples" OFF)

# Find dependencies
find_package(Threads REQUIRED)

# OpenMP for parallelization
find_package(OpenMP)
if(OpenMP_FOUND)
    set(CMAKE_C_FLAGS "${CMAKE_C_FLAGS} ${OpenMP_C_FLAGS}")
    set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} ${OpenMP_CXX_FLAGS}")
    set(CMAKE_EXE_LINKER_FLAGS "${CMAKE_EXE_LINKER_FLAGS} ${OpenMP_CXX_FLAGS}")
endif()

# OPUS support for audio decoding
if(WHISPER_OPUS)
    find_package(PkgConfig)
    pkg_check_modules(OPUS REQUIRED opus)
    add_compile_definitions(WHISPER_OPUS)
endif()

# SDL2 for examples
if(WHISPER_SDL2)
    find_package(SDL2 REQUIRED)
    add_compile_definitions(WHISPER_SDL2)
endif()

# Core source files
set(WHISPER_SOURCES
    ggml.c
    ggml-alloc.c
    ggml-backend.c
    ggml-backend-cpu.c
    ggml-backend-reg.c
    ggml-metal.m
    ggml-cuda.cu
    ggml-cann.c
    ggml-sycl.cpp
    ggml-rpc.c
    ggml-kompute.cpp
    whisper.cpp
)

# Headers
set(WHISPER_HEADERS
    ggml.h
    ggml-alloc.h
    ggml-backend.h
    whisper.h
)

# Main library
add_library(whisper ${WHISPER_SOURCES} ${WHISPER_HEADERS})
target_include_directories(whisper PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
target_link_libraries(whisper PUBLIC Threads::Threads)

if(OpenMP_FOUND)
    target_link_libraries(whisper PUBLIC OpenMP::OpenMP_CXX)
endif()

if(WHISPER_OPUS)
    target_link_libraries(whisper PUBLIC ${OPUS_LIBRARIES})
    target_include_directories(whisper PUBLIC ${OPUS_INCLUDE_DIRS})
endif()

# CLI executable
if(WHISPER_BUILD_CLI)
    add_executable(main main.cpp)
    target_link_libraries(main PRIVATE whisper)
    target_compile_definitions(main PRIVATE WHISPER_BUILD_CLI)

    if(WHISPER_OPUS)
        target_link_libraries(main PRIVATE ${OPUS_LIBRARIES})
    endif()

    # Install CLI
    install(TARGETS main RUNTIME DESTINATION bin)
endif()

# Server (for HTTP API)
if(WHISPER_BUILD_SERVER)
    add_executable(server server.cpp)
    target_link_libraries(server PRIVATE whisper)
    target_compile_definitions(server PRIVATE WHISPER_BUILD_SERVER)

    # Install server
    install(TARGETS server RUNTIME DESTINATION bin)
endif()

# Shared library
if(WHISPER_BUILD_SHARED)
    set_target_properties(whisper PROPERTIES
        POSITION_INDEPENDENT_CODE ON
        SOVERSION 1
        VERSION 1.5.0
    )
    install(TARGETS whisper LIBRARY DESTINATION lib)
    install(FILES ${WHISPER_HEADERS} DESTINATION include/whisper)
endif()

# Static library
if(WHISPER_BUILD_STATIC)
    add_library(whisper-static STATIC ${WHISPER_SOURCES})
    target_include_directories(whisper-static PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
    target_link_libraries(whisper-static PUBLIC Threads::Threads)
    if(OpenMP_FOUND)
        target_link_libraries(whisper-static PUBLIC OpenMP::OpenMP_CXX)
    endif()
    if(WHISPER_OPUS)
        target_link_libraries(whisper-static PUBLIC ${OPUS_LIBRARIES})
    endif()
    install(TARGETS whisper-static ARCHIVE DESTINATION lib)
endif()

# Install headers
install(FILES ${WHISPER_HEADERS} DESTINATION include/whisper)

# Tests
if(WHISPER_BUILD_TESTS)
    enable_testing()
    add_subdirectory(tests)
endif()

# Examples
if(WHISPER_BUILD_EXAMPLES)
    add_subdirectory(examples)
endif()

# Installation
install(DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}/models DESTINATION share/whisper/models)