cmake_minimum_required(VERSION 4.0)

find_package(cmake-bare REQUIRED PATHS node_modules/cmake-bare)

project(bare_pick_image_darwin C OBJC)

add_bare_module(bare_pick_image_darwin)

target_sources(
  ${bare_pick_image_darwin}
  PRIVATE
    binding.m
)

target_link_libraries(
  ${bare_pick_image_darwin}
  PRIVATE
    "-framework Foundation"
    "-framework AppKit"
    "-framework UniformTypeIdentifiers"
    "-framework ImageIO"
)

target_compile_options(
  ${bare_pick_image_darwin}
  PRIVATE
    -fobjc-arc
)
