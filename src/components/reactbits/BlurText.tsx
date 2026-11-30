"use client";

import React from "react";
import { motion } from "framer-motion";

interface BlurTextProps {
  text: string;
  delay?: number;
  className?: string;
  animateBy?: "words" | "letters";
  direction?: "top" | "bottom";
}

export const BlurText: React.FC<BlurTextProps> = ({
  text,
  delay = 0.05,
  className = "",
  animateBy = "words",
  direction = "top",
}) => {
  const elements = animateBy === "words" ? text.split(" ") : text.split("");

  return (
    <span className={`inline-block flex-wrap ${className}`}>
      {elements.map((element, index) => (
        <motion.span
          key={index}
          initial={{
            opacity: 0,
            filter: "blur(10px)",
            y: direction === "top" ? -12 : 12,
          }}
          animate={{
            opacity: 1,
            filter: "blur(0px)",
            y: 0,
          }}
          transition={{
            duration: 0.45,
            delay: index * delay,
            ease: "easeOut",
          }}
          className="inline-block mr-[0.25em]"
        >
          {element}
        </motion.span>
      ))}
    </span>
  );
};

